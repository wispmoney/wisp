import type {BankConnection} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {API_URL, expect, test} from '../../fixtures';
import {mockAccountsApi} from '../../utils/accounts';
import {fulfillJson, mockBankConnections, mockJson} from '../../utils/api-mocks';
import {accountRow, openAccount, panelRow, routeMockedBankApp} from '../../utils/bank-connections';
import {
  CHECKING,
  FILE_ACCOUNT_ID,
  IMPORTED_FILES,
  TODAY,
  expectCurrencyInside,
  expectInsideViewport,
  importSummary,
  mockFileImport,
  mockSetBalance,
} from '../../utils/file-import';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {overSettings} from '../../utils/settings';

test.describe('imports in Settings and on Accounts', () => {
  test.use({
    storageState: {cookies: [], origins: []},
    serviceWorkers: 'block',
    timezoneId: 'Europe/Amsterdam',
  });

  test.beforeEach(async ({page, baseURL}) => {
    await page.clock.setFixedTime(TODAY);
    await routeMockedBankApp(page, baseURL);
    // The account panel's own reads; each test answers the connections and imports.
    await mockAccountsApi(page, () => ({connections: []}));
  });

  test('Settings › Data lists imports newest first, opens one, and removes one after confirming, naming the account it takes, also on a second try', async ({
    page,
  }) => {
    const imports = [
      importSummary({
        id: '00000000-0000-4000-8000-000000000511',
        rowsDoubtful: 0,
        accounts: [
          {id: CHECKING.id, name: null, currency: 'EUR', created: false, removedWithImport: false},
          {
            id: FILE_ACCOUNT_ID,
            name: null,
            currency: 'EUR',
            created: true,
            removedWithImport: true,
          },
        ],
      }),
      importSummary({
        id: '00000000-0000-4000-8000-000000000512',
        filesCount: 1,
        rowsAdded: 0,
        rowsDoubtful: 0,
        createdAt: '2026-11-11T08:00:00.000Z',
      }),
      // Older imports, past the five that show before Show all.
      ...Array.from({length: 19}, (_, index) => {
        const day = String(index + 1).padStart(2, '0');
        return importSummary({
          id: `00000000-0000-4000-8000-0000000006${day}`,
          createdAt: `2026-09-${day}T08:00:00.000Z`,
          filesCount: 2,
          rowsDoubtful: 0,
        });
      }),
    ];
    await mockBankConnections(page, [MOCK_CONNECTION, IMPORTED_FILES]);
    const api = await mockFileImport(page, {imports});
    let removeFails = true;
    await page.route(`${API_URL}/bank-imports/*`, (route) => {
      if (route.request().method() !== 'DELETE' || !removeFails) return route.fallback();
      removeFails = false;
      return fulfillJson(route, {statusCode: 500, message: 'Internal server error'}, 500);
    });
    await mockJson(page, `${API_URL}/import-reminders`, {
      reminders: [
        {
          bankAccountId: FILE_ACCOUNT_ID,
          lastImportedAt: null,
          outOfDate: false,
          day: 1,
          paused: false,
        },
      ],
    });
    await page.goto('/settings/data');

    const group = page.getByRole('region', {name: 'Imports'});
    const list = group.getByTestId('bank-imports-list');
    const rows = list.getByTestId('bank-import-row');
    await expect(rows).toHaveCount(5);
    await expect(rows.nth(1)).toContainText('1 file · nothing new');
    await expect(rows.nth(1)).toContainText('Yesterday');
    await group.getByRole('button', {name: 'Show all 21'}).click();
    await expect(rows).toHaveCount(21);
    await expect(group.getByRole('button', {name: /^Show all/})).toHaveCount(0);

    await rows.first().click();
    const summary = page.getByRole('dialog', {name: 'Imported 3 files'});
    const wentTo = summary.getByTestId('bank-import-accounts').getByRole('listitem');
    await expect(wentTo).toHaveCount(2);
    await expect(wentTo.nth(0).getByTestId('bank-logo')).toBeVisible();
    await expect(wentTo.nth(0)).toContainText('Current account · ••1234 · EUR · Mock ASPSP');
    await expect(wentTo.nth(1)).toContainText('Example Card · EUR');
    // Its statement named no bank.
    await expect(wentTo.nth(1)).toContainText('New account · Unknown bank');
    await expect(wentTo.nth(1).getByTestId('bank-logo')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await page.keyboard.press('Escape');
    await expect(summary).toBeHidden();

    await rows.first().click();
    await summary.getByRole('button', {name: 'Remove import'}).click();
    const confirm = page.getByRole('dialog', {name: 'Remove this import?'});
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(
      'This removes the 212 transactions it added. Any that bank sync has picked up since then are kept. ' +
        'Example Card · EUR and its monthly import reminder are removed with it.',
    );
    await confirm.getByRole('button', {name: 'Remove import'}).click();
    await expect(page.getByText("Couldn't remove the import")).toBeVisible();
    await expect(confirm).toBeVisible();
    expect(api.removals).toEqual([]);
    await confirm.getByRole('button', {name: 'Remove import'}).click();
    await expect(page.getByText('Import removed')).toBeVisible();
    await expect(confirm).toBeHidden();
    expect(api.removals).toEqual(['00000000-0000-4000-8000-000000000511']);
    await expect(rows).toHaveCount(20);
    await expect(rows.first()).toContainText('1 file · nothing new');
    await expect(rows.filter({hasText: '3 files · 212 new'})).toHaveCount(0);
  });

  test("an import's summary opens its possible duplicates", async ({page}) => {
    await mockBankConnections(page, [MOCK_CONNECTION]);
    await mockFileImport(page, {imports: [importSummary({rowsDoubtful: 3})]});
    await page.goto('/settings/data');

    await page.getByTestId('bank-import-row').click();
    await page
      .getByRole('dialog')
      .getByRole('button', {name: 'Review 3 possible duplicates'})
      .click();
    await expect(
      overSettings(page).getByRole('heading', {name: 'Review 3 possible duplicates'}),
    ).toBeVisible();
  });

  test("an import's summary opens the account it went to and closes", async ({page}) => {
    await mockBankConnections(page, [MOCK_CONNECTION, IMPORTED_FILES]);
    await mockFileImport(page, {
      imports: [
        importSummary({
          rowsDoubtful: 0,
          accounts: [
            {
              id: FILE_ACCOUNT_ID,
              name: null,
              currency: 'EUR',
              created: true,
              removedWithImport: false,
            },
          ],
        }),
      ],
    });
    await page.goto('/settings/data');

    await page.getByTestId('bank-import-row').click();
    const dialog = overSettings(page);
    await dialog
      .getByRole('list', {name: 'Went to'})
      .getByRole('link', {name: 'Example Card · EUR'})
      .click();
    await expect(page).toHaveURL(new RegExp(`/accounts\\?accountId=${FILE_ACCOUNT_ID}$`));
    await expect(
      page.getByTestId('account-panel').getByRole('heading', {name: 'Example Card · EUR'}),
    ).toBeVisible();
    await expect(dialog).toBeHidden();
  });

  test("each import's summary opens with its own lists folded", async ({page}) => {
    await mockBankConnections(page, [MOCK_CONNECTION]);
    await mockFileImport(page, {
      imports: [
        importSummary({
          id: '00000000-0000-4000-8000-000000000541',
          rowsDoubtful: 0,
          rowsNotInBank: 2,
        }),
        importSummary({
          id: '00000000-0000-4000-8000-000000000542',
          rowsDoubtful: 0,
          rowsNotInBank: 0,
          createdAt: '2026-11-10T08:00:00.000Z',
        }),
      ],
    });
    await page.goto('/settings/data');
    const rows = page.getByTestId('bank-import-row');
    const dialog = overSettings(page);

    await rows.nth(0).click();
    await dialog.getByRole('button', {name: '2 rows not added'}).click();
    await expect(dialog).toContainText("so Wisp didn't add them");
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await rows.nth(1).click();
    await expect(dialog.getByTestId('bank-import-summary')).toBeVisible();
    await expect(dialog.getByTestId('bank-import-never-sent')).toHaveCount(0);
  });

  test('an open import closes once the list no longer has it, as after a removal in another tab', async ({
    page,
  }) => {
    await mockBankConnections(page, [MOCK_CONNECTION]);
    const api = await mockFileImport(page, {imports: [importSummary({rowsDoubtful: 0})]});
    await page.goto('/settings/data');

    await page.getByTestId('bank-import-row').filter({hasText: '3 files · 212 new'}).click();
    const summary = page.getByRole('dialog', {name: 'Imported 3 files'});
    await expect(summary).toBeVisible();
    api.imports = [];
    await page.clock.fastForward('10:00');
    const reread = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/bank-imports',
    );
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await reread;
    await expect(summary).toBeHidden();
    await expect(page.getByTestId('bank-import-row')).toHaveCount(0);
    const imports = page.getByRole('region', {name: 'Imports'});
    await expect(imports).toContainText(
      'No imports yet. Import a statement file from your bank to add its transactions.',
    );
    await imports.getByRole('button', {name: 'Import a file'}).click();
    await expect(overSettings(page)).toBeVisible();
  });

  test("an account's panel lists only the imports that wrote to it, removable from their summary, with the next file to import", async ({
    page,
  }) => {
    const mine = importSummary({
      id: '00000000-0000-4000-8000-000000000531',
      rowsDoubtful: 0,
      accounts: [
        {id: FILE_ACCOUNT_ID, name: null, currency: 'EUR', created: true, removedWithImport: false},
      ],
    });
    const other = importSummary({
      id: '00000000-0000-4000-8000-000000000532',
      rowsDoubtful: 0,
      createdAt: '2026-11-10T08:00:00.000Z',
    });
    await mockBankConnections(page, [MOCK_CONNECTION, IMPORTED_FILES]);
    const api = await mockFileImport(page, {imports: [mine, other]});
    await page.goto('/accounts');

    const panel = await openAccount(page, FILE_ACCOUNT_ID);
    await expect(panel.getByRole('heading', {name: 'Example Card · EUR'})).toBeVisible();
    await expect(panel.getByTestId('account-balance-source')).toContainText(
      'From your statement of 30 Oct',
    );
    const imports = panel.getByRole('region', {name: 'Imports'});
    await expect(imports.getByTestId('bank-import-row')).toHaveCount(1);
    await expect(imports.getByRole('button', {name: 'Import a newer file'})).toBeVisible();

    await imports.getByTestId('bank-import-row').click();
    await page.getByRole('dialog').getByRole('button', {name: 'Remove import'}).click();
    await page
      .getByRole('dialog', {name: 'Remove this import?'})
      .getByRole('button', {name: 'Remove import'})
      .click();
    await expect(page.getByText('Import removed')).toBeVisible();
    expect(api.removals).toEqual([mine.id]);
    await expect(imports.getByTestId('bank-import-row')).toHaveCount(0);
    await expect(imports).toContainText('No imports yet');
    await expect(imports.getByRole('button', {name: 'Import a file'})).toBeVisible();
  });

  test("an imported account's panel says where its balance comes from, and offers Add balance or Edit in a dialog", async ({
    page,
  }) => {
    test.setTimeout(20_000);
    const [base] = IMPORTED_FILES.bankAccounts;
    const accounts = [
      {
        ...base,
        id: FILE_ACCOUNT_ID,
        name: 'Example Wallet',
        currentBalanceAmount: null,
        balanceSource: null,
      },
      {
        ...base,
        id: '00000000-0000-4000-8000-000000000402',
        name: 'Example Savings',
        currentBalanceAmount: '-42.10000000',
        balanceSource: 'stated',
        balanceSourceDate: '2026-11-05',
      },
      {
        ...base,
        id: '00000000-0000-4000-8000-000000000403',
        name: 'Example Statement',
        currentBalanceAmount: '310.00000000',
        balanceSource: 'file',
      },
    ] satisfies BankConnection['bankAccounts'];
    const [wallet, savings, statement] = accounts;
    let connections: BankConnection[] = [{...IMPORTED_FILES, bankAccounts: accounts}];
    await mockBankConnections(page, () => connections);
    await mockFileImport(page);
    const amounts = await mockSetBalance(page, (account) => {
      connections = [
        {
          ...IMPORTED_FILES,
          bankAccounts: accounts.map((existing) =>
            existing.id === account.id ? {...existing, ...account, name: existing.name} : existing,
          ),
        },
      ];
    });
    await page.goto('/accounts');
    await expect(accountRow(page, wallet.id)).not.toContainText('€');
    await expect(accountRow(page, savings.id)).toContainText('-€42.10');
    await expect(accountRow(page, statement.id)).toContainText('€310.00');
    const balance = page.getByTestId('account-panel').getByTestId('account-balance');
    const source = page.getByTestId('account-panel').getByTestId('account-balance-source');

    // A statement's balance can be corrected too: an entered one holds until a later statement states one.
    await openAccount(page, statement.id);
    await expect(balance).toContainText('€310.00');
    await expect(source).toHaveText('From your statement of 30 OctEdit');

    await page.goto(`/accounts/${savings.id}`);
    await expect(balance).toContainText('-€42.10');
    await expect(source).toContainText('Entered 5 Nov');
    const editSavings = source.getByRole('button', {name: 'Edit balance of Example Savings'});
    await expect(editSavings).toHaveText('Edit');
    await editSavings.click();
    const balanceDialog = () => page.getByRole('dialog', {name: /^(Add|Edit) balance$/});
    let dialog = balanceDialog();
    await expect(dialog.getByRole('heading', {name: 'Edit balance'})).toBeVisible();
    await expect(dialog.getByLabel('Balance of Example Savings today')).toHaveValue('-42.10');
    await dialog.getByRole('button', {name: 'Cancel'}).click();
    await expect(dialog).toBeHidden();
    expect(amounts).toEqual([]);

    await page.goto(`/accounts/${wallet.id}`);
    await expect(source).toContainText('No balance yet');
    const addWallet = source.getByRole('button', {name: 'Add balance of Example Wallet'});
    await expect(addWallet).toHaveText('Add balance');
    await addWallet.click();
    dialog = balanceDialog();
    await expect(dialog.getByRole('heading', {name: 'Add balance'})).toBeVisible();
    await expect(
      dialog.getByText('Wisp works out earlier balances from your transactions.'),
    ).toBeVisible();
    const field = dialog.getByLabel('Balance of Example Wallet today');
    await animationsSettled(dialog);
    await expectCurrencyInside(field, 'EUR');
    const [fieldBox, cancelBox, saveBox] = await Promise.all([
      boxOf(field),
      boxOf(dialog.getByRole('button', {name: 'Cancel'})),
      boxOf(dialog.getByRole('button', {name: 'Save'})),
    ]);
    expect(cancelBox.y).toBeGreaterThanOrEqual(fieldBox.y + fieldBox.height);
    expect(saveBox.y).toBe(cancelBox.y);
    expect(saveBox.x).toBeGreaterThan(cancelBox.x);
    await field.fill('99.5');
    await dialog.getByRole('button', {name: 'Save'}).click();

    await expect(dialog).toBeHidden();
    expect(amounts).toEqual(['99.5']);
    await expect(balance).toContainText('€99.50');
    await expect(source).toContainText('Entered 12 Nov');
    await expect(
      source.getByRole('button', {name: 'Edit balance of Example Wallet'}),
    ).toBeVisible();

    await page.setViewportSize({width: 390, height: 844});
    await page.goto(`/accounts/${savings.id}`);
    await editSavings.click();
    dialog = balanceDialog();
    const phoneField = dialog.getByLabel('Balance of Example Savings today');
    await expectInsideViewport(page, dialog.getByRole('button', {name: 'Cancel'}));
    await animationsSettled(dialog);
    await expectCurrencyInside(phoneField, 'EUR');
    const [phoneFieldBox, phoneSave, phoneCancel] = await Promise.all([
      boxOf(phoneField),
      boxOf(dialog.getByRole('button', {name: 'Save'})),
      boxOf(dialog.getByRole('button', {name: 'Cancel'})),
    ]);
    expect(phoneSave.y).toBeGreaterThanOrEqual(phoneFieldBox.y + phoneFieldBox.height);
    expect(phoneCancel.y).toBeGreaterThan(phoneSave.y);
    expect(Math.abs(phoneSave.width - phoneFieldBox.width)).toBeLessThanOrEqual(1);
    await phoneField.fill('-40.00');
    await phoneField.press('Enter');
    await expect(dialog).toBeHidden();
    expect(amounts).toEqual(['99.5', '-40.00']);
    await expect(balance).toContainText('-€40.00');
  });

  test('shows imported-files accounts with no consent, sync or reconnecting', async ({page}) => {
    let fileRefreshes = 0;
    await page.route(`${API_URL}/bank-connections/${IMPORTED_FILES.id}/refresh`, (route) => {
      fileRefreshes += 1;
      return route.fulfill({status: 409});
    });
    await mockBankConnections(page, [IMPORTED_FILES, MOCK_CONNECTION]);
    await mockFileImport(page);
    await page.goto('/accounts');

    // Its statements named no bank, so it sits last, under Unknown bank.
    const bank = page.getByRole('region', {name: 'Unknown bank'});
    const row = bank.getByTestId(`account-row-${FILE_ACCOUNT_ID}`);
    await expect(row).toContainText('Example Card · EUR');
    await expect(bank.getByTestId('account-freshness')).toHaveText('Imported');
    await expect(bank.getByRole('button', {name: /Reconnect|Import/})).toHaveCount(0);
    await expect(page.getByTestId('accounts-attention-count')).toHaveCount(0);

    const panel = await openAccount(page, FILE_ACCOUNT_ID);
    await expect(panelRow(panel, 'Status')).toHaveText('StatusImported');
    await expect(panel.getByTestId('account-bank-picker')).toHaveText('Choose a bank');
    await expect(
      panel.getByRole('region', {name: 'Imports'}).getByRole('button', {name: 'Import a file'}),
    ).toBeVisible();
    await expect(panelRow(panel, 'Access until')).toHaveCount(0);
    // With nothing to list, Transactions offers no way to an empty list.
    const transactions = panel.getByRole('region', {name: 'Transactions'});
    await expect(transactions).toContainText('No transactions yet');
    await expect(transactions.getByRole('link', {name: 'All'})).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Reconnect'})).toHaveCount(0);
    await expect(panel.getByRole('button', {name: 'Remove account'})).toBeVisible();
    expect(fileRefreshes).toBe(0);
  });
});
