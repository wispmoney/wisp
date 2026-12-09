import type {BankConnection} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {API_URL, expect, test} from '../../fixtures';
import {mockAccountsApi} from '../../utils/accounts';
import {fulfillJson, mockBankConnections} from '../../utils/api-mocks';
import {accountRow, openAccount, routeMockedBankApp} from '../../utils/bank-connections';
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

test.describe('imports on Accounts', () => {
  test.use({
    storageState: {cookies: [], origins: []},
    serviceWorkers: 'block',
    timezoneId: 'Europe/Amsterdam',
  });

  test.beforeEach(async ({page, baseURL}) => {
    await page.clock.setFixedTime(TODAY);
    await routeMockedBankApp(page, baseURL);
    // An account page's own reads; each test answers the connections and imports.
    await mockAccountsApi(page, () => ({connections: []}));
  });

  test('the Imports tab lists imports newest first, opens one, and removes one after confirming, also on a second try, which takes it off the list', async ({
    page,
  }) => {
    const imports = [
      importSummary({
        id: '00000000-0000-4000-8000-000000000511',
        rowsDoubtful: 0,
        accounts: [
          {id: CHECKING.id, name: null, currency: 'EUR', created: false},
          {id: FILE_ACCOUNT_ID, name: null, currency: 'EUR', created: true},
        ],
      }),
      importSummary({
        id: '00000000-0000-4000-8000-000000000512',
        filesCount: 1,
        rowsAdded: 0,
        rowsDoubtful: 0,
        createdAt: '2026-11-11T08:00:00.000Z',
      }),
      // Enough older imports to fill the list past what shows before Show all.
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
    await page.goto('/accounts');

    const fileFreshness = accountRow(page, FILE_ACCOUNT_ID).getByTestId('account-freshness');
    await expect(fileFreshness).toHaveText('File up to 30 Oct · imported today');
    await page.getByRole('tab', {name: 'Imports'}).click();
    await expect(page).toHaveURL(/\/accounts\?tab=imports$/);
    const list = page.getByTestId('bank-imports-list');
    await expect(list.getByTestId('bank-import-row')).toHaveCount(20);
    const rows = list.getByTestId('bank-import-row');
    await expect(rows.nth(1)).toContainText('1 file · nothing new');
    await expect(rows.nth(1)).toContainText('Yesterday');
    await page.getByRole('button', {name: 'Show all'}).click();
    await expect(rows).toHaveCount(21);
    await expect(page.getByRole('button', {name: 'Show all'})).toHaveCount(0);

    await rows.first().getByRole('button', {name: '3 files · 212 new', exact: true}).click();
    const summary = page.getByRole('dialog', {name: 'Imported 3 files'});
    const wentTo = summary.getByTestId('bank-import-accounts').getByRole('listitem');
    await expect(wentTo).toHaveCount(2);
    await expect(wentTo.nth(0).getByTestId('bank-logo')).toBeVisible();
    await expect(wentTo.nth(0)).toContainText('Current account · ••1234 · EUR · Mock ASPSP');
    await expect(wentTo.nth(1)).toContainText('Example Card · EUR');
    await expect(wentTo.nth(1)).toContainText('New account · Imported files');
    await expect(wentTo.nth(1).getByTestId('bank-logo')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    await page.keyboard.press('Escape');
    await expect(summary).toBeHidden();

    await rows.first().getByRole('button', {name: '3 files · 212 new', exact: true}).click();
    await summary.getByRole('button', {name: 'Remove import'}).click();
    const confirm = page.getByRole('dialog', {name: 'Remove this import?'});
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(
      'This removes the 212 transactions it added. Any that bank sync has picked up since then are kept. ' +
        'The account it created is removed too, unless another import also added transactions to it.',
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
    await expect(list.getByRole('button', {name: '3 files · 212 new'})).toHaveCount(0);

    await page.getByRole('tab', {name: 'Accounts'}).click();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(fileFreshness).toContainText('No statement file yet');
  });

  test("an import's summary opens its possible duplicates", async ({page}) => {
    await mockBankConnections(page, [MOCK_CONNECTION]);
    await mockFileImport(page, {imports: [importSummary({rowsDoubtful: 3})]});
    await page.goto('/accounts?tab=imports');

    await page.getByTestId('bank-import-row').getByRole('button').click();
    await page
      .getByRole('dialog')
      .getByRole('button', {name: 'Review 3 possible duplicates'})
      .click();
    await expect(
      page.getByRole('dialog').getByRole('heading', {name: 'Review 3 possible duplicates'}),
    ).toBeVisible();
  });

  test("an import's summary opens the account it went to and closes", async ({page}) => {
    await mockBankConnections(page, [MOCK_CONNECTION, IMPORTED_FILES]);
    await mockFileImport(page, {
      imports: [
        importSummary({
          rowsDoubtful: 0,
          accounts: [{id: FILE_ACCOUNT_ID, name: null, currency: 'EUR', created: true}],
        }),
      ],
    });
    await page.goto('/accounts?tab=imports');

    await page.getByTestId('bank-import-row').getByRole('button').click();
    const dialog = page.getByRole('dialog');
    await dialog
      .getByRole('list', {name: 'Went to'})
      .getByRole('link', {name: 'Example Card · EUR'})
      .click();
    await expect(page).toHaveURL(new RegExp(`/accounts/${FILE_ACCOUNT_ID}$`));
    await expect(page.getByRole('heading', {name: 'Example Card · EUR', level: 1})).toBeVisible();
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
    await page.goto('/accounts?tab=imports');
    const rows = page.getByTestId('bank-import-row');
    const dialog = page.getByRole('dialog');

    await rows.nth(0).getByRole('button').click();
    await dialog.getByRole('button', {name: '2 rows not added'}).click();
    await expect(dialog).toContainText("so Wisp didn't add them");
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();

    await rows.nth(1).getByRole('button').click();
    await expect(dialog.getByTestId('bank-import-summary')).toBeVisible();
    await expect(dialog.getByTestId('bank-import-never-sent')).toHaveCount(0);
  });

  test('an open import closes once the list no longer has it, as after a removal in another tab', async ({
    page,
  }) => {
    await mockBankConnections(page, [MOCK_CONNECTION]);
    const api = await mockFileImport(page, {imports: [importSummary({rowsDoubtful: 0})]});
    await page.goto('/accounts?tab=imports');

    await page
      .getByTestId('bank-import-row')
      .getByRole('button', {name: '3 files · 212 new'})
      .click();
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
  });

  test("an account's page lists only the imports that wrote to it, removable from their summary, and says which dates it covers", async ({
    page,
  }) => {
    const mine = importSummary({
      id: '00000000-0000-4000-8000-000000000531',
      rowsDoubtful: 0,
      accounts: [{id: FILE_ACCOUNT_ID, name: null, currency: 'EUR', created: true}],
    });
    const other = importSummary({
      id: '00000000-0000-4000-8000-000000000532',
      rowsDoubtful: 0,
      createdAt: '2026-11-10T08:00:00.000Z',
    });
    await mockBankConnections(page, [MOCK_CONNECTION, IMPORTED_FILES]);
    const api = await mockFileImport(page, {imports: [mine, other]});
    await page.goto('/accounts');

    await openAccount(page, FILE_ACCOUNT_ID);
    await expect(page.getByRole('heading', {name: 'Example Card · EUR', level: 1})).toBeVisible();
    const imports = page.getByRole('region', {name: 'Imports for this account'});
    await expect(imports.getByTestId('bank-import-row')).toHaveCount(1);
    const about = page.getByTestId('account-about');
    await expect(about).toContainText('Imported files');
    await expect(about.getByRole('button', {name: 'Import a newer file'})).toBeVisible();

    await imports.getByTestId('bank-import-row').getByRole('button').click();
    await page.getByRole('dialog').getByRole('button', {name: 'Remove import'}).click();
    await page
      .getByRole('dialog', {name: 'Remove this import?'})
      .getByRole('button', {name: 'Remove import'})
      .click();
    await expect(page.getByText('Import removed')).toBeVisible();
    expect(api.removals).toEqual([mine.id]);
    await expect(imports.getByTestId('bank-import-row')).toHaveCount(0);
  });

  test("offers Add balance or Edit on an imported-files account's page as its balance comes, in a dialog", async ({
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
    const balance = page.getByTestId('account-balance');

    await openAccount(page, statement.id);
    await expect(balance).toContainText('€310.00');
    await expect(balance.getByRole('button', {name: /balance/})).toHaveCount(0);

    await page.goto(`/accounts/${savings.id}`);
    await expect(balance).toContainText('-€42.10');
    const editSavings = balance.getByRole('button', {name: 'Edit balance of Example Savings'});
    await expect(editSavings).toHaveText('Edit');
    await editSavings.click();
    let dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('heading', {name: 'Edit balance'})).toBeVisible();
    await expect(dialog.getByLabel('Balance of Example Savings today')).toHaveValue('-42.10');
    await dialog.getByRole('button', {name: 'Cancel'}).click();
    await expect(dialog).toBeHidden();
    expect(amounts).toEqual([]);

    await page.goto(`/accounts/${wallet.id}`);
    await expect(balance).toContainText('No balance yet');
    const addWallet = balance.getByRole('button', {name: 'Add balance of Example Wallet'});
    await expect(addWallet).toHaveText('Add balance');
    await addWallet.click();
    dialog = page.getByRole('dialog');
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
    await expect(
      balance.getByRole('button', {name: 'Edit balance of Example Wallet'}),
    ).toBeVisible();

    await page.setViewportSize({width: 390, height: 844});
    await page.goto(`/accounts/${savings.id}`);
    await editSavings.click();
    dialog = page.getByRole('dialog');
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

    const row = accountRow(page, FILE_ACCOUNT_ID);
    await expect(row.getByRole('link', {name: 'Example Card · EUR'})).toBeVisible();
    await expect(row.getByTestId('account-bank-logo').locator('svg')).toBeVisible();
    await expect(row.getByTestId('account-freshness')).toHaveText('No statement file yet');
    await expect(page.getByRole('link', {name: /needs attention|reconnecting/})).toHaveCount(0);

    const about = await openAccount(page, FILE_ACCOUNT_ID);
    await expect(about.getByText('Data from', {exact: true}).locator('xpath=..')).toContainText(
      'Imported files',
    );
    await expect(about.getByRole('button', {name: 'Import a file'})).toBeVisible();
    for (const label of ['Bank', 'Access until', 'Updated'])
      await expect(about.getByText(label, {exact: true})).toHaveCount(0);
    // With nothing to list, Transactions offers no way to an empty list.
    const transactions = page.getByRole('region', {name: 'Transactions'});
    await expect(transactions).toContainText('No transactions yet');
    await expect(transactions.getByRole('link', {name: 'All in Transactions'})).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Reconnect'})).toHaveCount(0);
    await expect(
      page.getByTestId('account-settings').getByRole('button', {name: 'Remove account'}),
    ).toBeVisible();
    expect(fileRefreshes).toBe(0);
  });
});
