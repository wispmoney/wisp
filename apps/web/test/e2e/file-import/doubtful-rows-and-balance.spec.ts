import {type BankConnection, type BankImportDoubtfulRow} from '@wisp/contracts';

import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {API_URL, accountsPage, expect, test} from '../../fixtures';
import {mockAccountsApi} from '../../utils/accounts';
import {fulfillJson, mockBankConnections} from '../../utils/api-mocks';
import {openAccount, routeMockedBankApp} from '../../utils/bank-connections';
import {
  CHECKING,
  FILE_ACCOUNT_ID,
  IMPORTED_FILES,
  TODAY,
  created,
  expectCurrencyInside,
  importFound,
  importSummary,
  mockFileImport,
  mockSetBalance,
  openImport,
  statement,
} from '../../utils/file-import';
import {animationsSettled, boxOf, expectOnCard, expectTheme, storeTheme} from '../../utils/layout';
import {overSettings} from '../../utils/settings';
import {countAfterToasts, toasts} from '../../utils/toasts';

const SYNCED_LINE =
  "Your bank has usually sent these already, so you can skip any you're unsure of.";

test.describe('possible duplicates and balances, against a mocked API', () => {
  test.use({
    storageState: {cookies: [], origins: []},
    serviceWorkers: 'block',
    timezoneId: 'Europe/Amsterdam',
  });

  test.beforeEach(async ({page, baseURL}) => {
    await page.clock.setFixedTime(TODAY);
    await routeMockedBankApp(page, baseURL);
    await mockBankConnections(page, [MOCK_CONNECTION]);
  });

  test('reviews doubtful rows in place, changes a choice, saves every answer and returns to the summary', async ({
    page,
  }) => {
    const summary = importSummary({rowsDoubtful: 3});
    const rows: BankImportDoubtfulRow[] = [
      doubtfulRow('00000000-0000-4000-8000-000000000601', 'Example Grocer', '-23.40', [
        candidate('00000000-0000-4000-8000-000000000701', 'Example Grocer', '-23.40'),
        candidate(
          '00000000-0000-4000-8000-000000000702',
          'Example Grocer Outlet',
          '-23.40',
          '2026-10-03',
        ),
      ]),
      doubtfulRow('00000000-0000-4000-8000-000000000602', 'Example Refund', '12.00', [
        candidate('00000000-0000-4000-8000-000000000703', 'Example Refund', '12.00'),
      ]),
      doubtfulRow(
        '00000000-0000-4000-8000-000000000603',
        'Example Bakery',
        '-3.10',
        [candidate('00000000-0000-4000-8000-000000000704', 'Example Bakery Amsterdam', '-3.10')],
        '00000000-0000-4000-8000-000000000801',
      ),
    ];
    const api = await mockFileImport(page, {imports: [summary], doubtfulRows: rows});
    await storeTheme(page, 'light');
    await page.goto('/settings/data');
    await expectTheme(page, 'light');
    await page
      .getByRole('region', {name: 'Imports'})
      .getByRole('button', {name: /files? ·/})
      .filter({hasText: '3 files · 212 new'})
      .click();
    const dialog = overSettings(page);
    await dialog.getByRole('button', {name: 'Review 3 possible duplicates'}).click();

    await expect(dialog.getByRole('heading', {name: 'Review 3 possible duplicates'})).toBeVisible();
    const blocks = dialog.getByRole('list', {name: 'Possible duplicates'}).locator(':scope > li');
    await expect(blocks).toHaveCount(3);
    const [first, second, third] = [blocks.nth(0), blocks.nth(1), blocks.nth(2)];
    await animationsSettled(dialog);
    await expectOnCard(dialog);
    await expect(
      dialog.getByText(
        'Some are in Wisp twice, from the file and from your bank. Until you answer, both count in your totals.',
      ),
    ).toBeVisible();
    await expect(dialog.getByText(SYNCED_LINE)).toHaveCount(0);
    await expect(third).toContainText('1 Oct · from the file, already in Wisp');
    await expect(third).toContainText('Your bank also sent');
    await expect(third.getByRole('radio').nth(1)).toHaveAccessibleName(
      'Different payments, keep both',
    );
    await expect(first).toContainText('Example Grocer');
    await expect(first).toContainText('1 Oct · from the file');
    await expect(first).toContainText('Same as one of these?');
    await expect(first.getByText('1 Oct · same day')).toBeVisible();
    await expect(first.getByText('3 Oct · 2 days later')).toBeVisible();
    const firstChoices = first.getByRole('radio');
    await expect(firstChoices).toHaveCount(3);
    for (const choice of await firstChoices.all()) await expect(choice).not.toBeChecked();
    await expect(firstChoices.nth(2)).toHaveAccessibleName("No, it's a new transaction");
    const save = dialog.getByRole('button', {name: /^Save/});
    await expect(save).toBeDisabled();

    const outlet = first.getByRole('radio', {name: 'Same as Example Grocer Outlet on 3 Oct'});
    await first.getByText("It's a new transaction").click();
    await expect(firstChoices.nth(2)).toBeChecked();
    await firstChoices.nth(2).press('ArrowUp');
    await expect(outlet).toBeChecked();
    await expect(firstChoices.nth(2)).not.toBeChecked();
    await expect(save).toHaveText('Save answer');
    await second.getByText("It's a new transaction").click();
    await third.getByText('Example Bakery Amsterdam').click();
    await expect(
      third.getByRole('radio', {name: 'Same as Example Bakery Amsterdam on 1 Oct'}),
    ).toBeChecked();
    await expect(save).toHaveText('Save 3 answers');
    expect(api.resolves).toEqual([]);

    const amounts = first.locator('.numeric');
    await expect(amounts).toHaveCount(3);
    const rights = await Promise.all(
      (await amounts.all()).map(async (amount) => {
        const box = await boxOf(amount);
        return Math.round(box.x + box.width);
      }),
    );
    expect(new Set(rights).size).toBe(1);

    await save.click();
    await expect(dialog.getByRole('heading', {name: 'Imported 3 files'})).toBeVisible();
    await expect(dialog.getByText('Possible duplicates')).toHaveCount(0);
    await expect(dialog.getByText('New transactions', {exact: true}).locator('..')).toContainText(
      '213',
    );
    expect(api.resolves).toEqual([
      {decision: 'duplicate', transactionId: '00000000-0000-4000-8000-000000000702'},
      {decision: 'new'},
      {decision: 'duplicate', transactionId: '00000000-0000-4000-8000-000000000704'},
    ]);
  });

  test('keeps a doubtful row whose answer failed open with its choice, and saves only the rows with one', async ({
    page,
  }) => {
    const summary = importSummary({
      rowsDoubtful: 4,
      accounts: [
        {
          id: FILE_ACCOUNT_ID,
          name: null,
          currency: 'EUR',
          created: false,
          removedWithImport: false,
        },
      ],
    });
    const rows: BankImportDoubtfulRow[] = [
      doubtfulRow('00000000-0000-4000-8000-000000000611', 'Example Grocer', '-23.40', [
        candidate('00000000-0000-4000-8000-000000000711', 'Example Grocer', '-23.40'),
      ]),
      doubtfulRow('00000000-0000-4000-8000-000000000612', 'Example Refund', '12.00', []),
      doubtfulRow('00000000-0000-4000-8000-000000000613', 'Example Bakery', '-3.10', [
        candidate('00000000-0000-4000-8000-000000000713', 'Example Bakery', '-3.10'),
      ]),
      doubtfulRow('00000000-0000-4000-8000-000000000614', 'Example Florist', '-18.00', [
        candidate('00000000-0000-4000-8000-000000000714', 'Example Florist', '-18.00'),
      ]),
    ].map((row) => ({...row, bankAccountId: FILE_ACCOUNT_ID}));
    await mockBankConnections(page, [MOCK_CONNECTION, IMPORTED_FILES]);
    const api = await mockFileImport(page, {imports: [summary], doubtfulRows: rows});
    const refundFailures = [429, 500];
    await page.route(
      `${API_URL}/bank-imports/*/doubtful-rows/00000000-0000-4000-8000-000000000612/resolve`,
      (route) => {
        const status = refundFailures.shift();
        if (!status) return route.fallback();
        return fulfillJson(route, {statusCode: status, message: 'Synthetic failure'}, status);
      },
    );
    await storeTheme(page, 'dark');
    await page.goto('/settings/data');
    await expectTheme(page, 'dark');
    await page
      .getByRole('region', {name: 'Imports'})
      .getByRole('button', {name: /files? ·/})
      .filter({hasText: '3 files · 212 new'})
      .click();
    const dialog = overSettings(page);
    await dialog.getByRole('button', {name: 'Review 4 possible duplicates'}).click();
    const blocks = dialog.getByRole('list', {name: 'Possible duplicates'}).locator(':scope > li');
    const [grocer, refund, bakery, florist] = [0, 1, 2, 3].map((index) => blocks.nth(index));
    await expect(blocks).toHaveCount(4);
    await animationsSettled(dialog);
    await expectOnCard(dialog);
    await expect(dialog.getByText(SYNCED_LINE)).toHaveCount(0);
    await expect(refund).toContainText('Nothing already in Wisp matches it now');
    await expect(refund.getByRole('radio')).toHaveCount(1);

    await grocer.getByText('Example Grocer', {exact: true}).last().click();
    await refund.getByText("It's a new transaction").click();
    await bakery.getByText("It's a new transaction").click();
    await expect(dialog.getByText('1 left for later')).toBeVisible();
    await dialog.getByRole('button', {name: 'Save 3 answers'}).click();

    await expect(grocer.getByRole('status')).toHaveText(
      'Marked as the same as Example Grocer on 1 Oct',
    );
    await expect(grocer.getByRole('radio')).toHaveCount(0);
    await expect(toasts(page)).toHaveText(/^Too many requests/);
    await expect(dialog.getByRole('button', {name: 'Save 2 answers'})).toBeEnabled();
    await expect(refund.getByRole('alert')).toHaveCount(0);
    await expect(bakery.getByRole('radio', {name: "It's a new transaction"})).toBeChecked();

    await dialog.getByRole('button', {name: 'Save 2 answers'}).click();
    await expect(bakery.getByRole('status')).toHaveText('Kept as new');
    await expect(refund.getByRole('alert')).toHaveText(
      "Couldn't save this answer. Save to try again.",
    );
    expect(await countAfterToasts(page, page.getByText(/Couldn.t save/))).toBe(1);
    await expect(refund.getByRole('radio', {name: "It's a new transaction"})).toBeChecked();
    for (const choice of await florist.getByRole('radio').all())
      await expect(choice).not.toBeChecked();
    await expect(dialog.getByRole('heading', {name: 'Review 4 possible duplicates'})).toBeVisible();

    await dialog.getByRole('button', {name: 'Save answer'}).click();
    await expect(refund.getByRole('status')).toHaveText('Kept as new');
    await expect(florist.getByRole('radio')).toHaveCount(2);
    await expect(dialog.getByRole('button', {name: 'Save answer'})).toBeDisabled();
    expect(api.resolves).toEqual([
      {decision: 'duplicate', transactionId: '00000000-0000-4000-8000-000000000711'},
      {decision: 'new'},
      {decision: 'new'},
    ]);
  });

  test('shows a long list of rows to check 50 at a time, and choices on every shown row are saved', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const summary = importSummary({rowsDoubtful: 120});
    const rows = Array.from({length: 120}, (_, index) =>
      doubtfulRow(
        `00000000-0000-4000-8000-000000001${String(index).padStart(3, '0')}`,
        `Example Payee ${index + 1}`,
        '-4.20',
        [
          candidate(
            `00000000-0000-4000-8000-000000002${String(index).padStart(3, '0')}`,
            `Example Payee ${index + 1}`,
            '-4.20',
          ),
        ],
      ),
    );
    const api = await mockFileImport(page, {imports: [summary], doubtfulRows: rows});
    await page.goto('/settings/data');
    await page
      .getByRole('region', {name: 'Imports'})
      .getByRole('button', {name: /files? ·/})
      .filter({hasText: '3 files · 212 new'})
      .click();
    const dialog = overSettings(page);
    await dialog.getByRole('button', {name: 'Review 120 possible duplicates'}).click();

    await expect(
      dialog.getByRole('heading', {name: 'Review 120 possible duplicates'}),
    ).toBeVisible();
    await expect(dialog.getByText(SYNCED_LINE)).toBeVisible();
    const blocks = dialog.getByRole('list', {name: 'Possible duplicates'}).locator(':scope > li');
    await expect(blocks).toHaveCount(50);
    await expect(blocks.last()).toContainText('Example Payee 50');
    await blocks.nth(0).getByText("It's a new transaction").click();
    await blocks.nth(49).getByText('Example Payee 50', {exact: true}).last().click();
    const save = dialog.getByRole('button', {name: /^Save/});
    await expect(save).toHaveText('Save 2 answers');

    await dialog.getByRole('button', {name: 'Show 50 more'}).click();
    await expect(blocks).toHaveCount(100);
    await expect(blocks.nth(50).getByRole('radio').first()).toBeFocused();
    await expect
      .poll(async () => {
        const [row, choice, bar] = await Promise.all([
          boxOf(blocks.nth(50)),
          boxOf(blocks.nth(50).locator('label').first()),
          boxOf(save.locator('..')),
        ]);
        return row.y >= 0 && choice.y + choice.height <= bar.y;
      })
      .toBe(true);
    await expect(blocks.nth(0).getByRole('radio', {name: "It's a new transaction"})).toBeChecked();
    await blocks.nth(50).getByText("It's a new transaction").click();
    await expect(save).toHaveText('Save 3 answers');

    await dialog.getByRole('button', {name: 'Show 20 more'}).focus();
    await page.keyboard.press('Enter');
    await expect(blocks).toHaveCount(120);
    await expect(blocks.nth(100).getByRole('radio').first()).toBeFocused();
    await expect(dialog.getByRole('button', {name: /^Show \d+ more$/})).toHaveCount(0);
    await blocks.nth(119).getByText("It's a new transaction").click();
    await expect(save).toHaveText('Save 4 answers');
    await expect(dialog.getByText('116 left for later')).toBeVisible();

    await save.click();
    await expect(blocks.nth(119).getByRole('status')).toHaveText('Kept as new');
    await expect(blocks.nth(49).getByRole('status')).toHaveText(
      'Marked as the same as Example Payee 50 on 1 Oct',
    );
    await expect(blocks).toHaveCount(120);
    await expect(blocks.nth(1).getByRole('radio')).toHaveCount(2);
    await expect(
      dialog.getByRole('heading', {name: 'Review 120 possible duplicates'}),
    ).toBeVisible();
    expect(api.resolves).toEqual([
      {decision: 'new'},
      {decision: 'duplicate', transactionId: '00000000-0000-4000-8000-000000002049'},
      {decision: 'new'},
      {decision: 'new'},
    ]);
  });

  test('asks for the balance today of an imported-files account that has none, and saves it in place', async ({
    page,
  }) => {
    const newAccount = {
      ...IMPORTED_FILES.bankAccounts[0],
      currentBalanceAmount: null,
      balanceUpdatedAt: null,
      balanceSource: null,
    };
    let connections: BankConnection[] = [MOCK_CONNECTION];
    await mockAccountsApi(page, () => ({connections: []}));
    await mockBankConnections(page, () => connections);
    const summary = importSummary({
      filesCount: 1,
      rowsDoubtful: 0,
      accounts: [
        {
          id: FILE_ACCOUNT_ID,
          name: 'NL91 ABNA 0417 1643 00',
          currency: 'EUR',
          created: true,
          removedWithImport: false,
        },
      ],
      accountsWithoutBalance: [
        {id: FILE_ACCOUNT_ID, name: 'NL91 ABNA 0417 1643 00', currency: 'EUR'},
      ],
    });
    const api = await mockFileImport(page, {
      uploads: [
        async (route, api) => {
          connections = [{...IMPORTED_FILES, bankAccounts: [newAccount]}, MOCK_CONNECTION];
          await created(summary)(route, api);
        },
      ],
    });
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    const amounts = await mockSetBalance(
      page,
      (account) => {
        connections = [{...IMPORTED_FILES, bankAccounts: [account]}, MOCK_CONNECTION];
        api.imports = api.imports.map((existing) => ({...existing, accountsWithoutBalance: []}));
      },
      held,
    );
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('statement.xml')]);
    await importFound(dialog);

    const prompt = dialog.getByRole('region', {name: 'Balances'});
    const field = prompt.getByLabel('Balance of Example Card · EUR today');
    await expect(field).toBeVisible();
    await expect(
      prompt.getByText('Wisp works out earlier balances from your transactions.'),
    ).toBeVisible();
    await expectCurrencyInside(field, 'EUR');
    const [fieldBox, saveBox] = await Promise.all([
      boxOf(field),
      boxOf(prompt.getByRole('button', {name: 'Save'})),
    ]);
    expect(saveBox.y).toBeGreaterThanOrEqual(fieldBox.y + fieldBox.height);
    await expect(page.getByRole('dialog')).toHaveCount(1);

    await field.fill('1250.405');
    await prompt.getByRole('button', {name: 'Save'}).click();
    await expect(prompt.getByRole('alert')).toContainText('Enter an amount');
    await expect(field).toHaveAttribute('aria-invalid', 'true');
    expect(amounts).toEqual([]);

    try {
      await field.fill('1250,40');
      await expect(prompt.getByRole('alert')).toHaveCount(0);
      await prompt.getByRole('button', {name: 'Save'}).click();
      await expect(prompt.getByRole('button', {name: 'Saving…'})).toBeDisabled();
    } finally {
      release();
    }

    await expect(prompt.getByRole('status')).toContainText('€1,250.40');
    await expect(prompt.getByRole('status')).toContainText('Saved');
    await expect(field).toHaveCount(0);
    expect(amounts).toEqual(['1250.40']);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);

    await dialog.getByRole('button', {name: 'Done'}).click();
    await expect(dialog).toBeHidden();
    await expect(accountsPage(page).account('Example Card · EUR')).toContainText('€1,250.40');
    const panel = await openAccount(page, FILE_ACCOUNT_ID);
    await expect(panel).toContainText('€1,250.40');
    await expect(
      panel.getByRole('button', {name: 'Edit balance of Example Card · EUR'}),
    ).toBeVisible();
  });

  test('closes the summary without a balance, and a refused save says why', async ({page}) => {
    await mockBankConnections(page, [
      {
        ...IMPORTED_FILES,
        bankAccounts: [
          {...IMPORTED_FILES.bankAccounts[0], currentBalanceAmount: null, balanceSource: null},
        ],
      },
      MOCK_CONNECTION,
    ]);
    const summary = importSummary({
      filesCount: 1,
      rowsDoubtful: 0,
      accounts: [
        {
          id: FILE_ACCOUNT_ID,
          name: null,
          currency: 'EUR',
          created: false,
          removedWithImport: false,
        },
      ],
      accountsWithoutBalance: [{id: FILE_ACCOUNT_ID, name: null, currency: 'EUR'}],
    });
    await mockFileImport(page, {imports: [summary], uploads: [created(summary)]});
    await page.route(`${API_URL}/bank-connections/*/accounts/*/balance`, (route) =>
      fulfillJson(route, {statusCode: 409, message: 'Refused.', code: 'balance_from_bank'}, 409),
    );
    await page.goto('/accounts');
    const dialog = await openImport(page);
    await dialog.getByTestId('bank-import-file-input').setInputFiles([statement('statement.xml')]);
    await importFound(dialog);
    const prompt = dialog.getByRole('region', {name: 'Balances'});
    await prompt.getByLabel('Balance of Example Card · EUR today').fill('-40.5');
    await prompt.getByRole('button', {name: 'Save'}).click();

    await expect(toasts(page)).toContainText("This account's balance comes from its bank");
    await expect(prompt.getByRole('button', {name: 'Save'})).toBeEnabled();
    await dialog.getByRole('button', {name: 'Done'}).click();
    await expect(dialog).toBeHidden();
  });
});

function doubtfulRow(
  id: string,
  description: string,
  amount: string,
  candidates: BankImportDoubtfulRow['candidates'],
  importedTransactionId: string | null = null,
): BankImportDoubtfulRow {
  return {
    id,
    bankAccountId: CHECKING.id,
    importedTransactionId,
    row: {
      bookingDate: '2026-10-01',
      valueDate: '2026-10-01',
      amount,
      currency: 'EUR',
      balanceAfter: null,
      bankReference: null,
      counterpartyName: null,
      description,
      remittanceInformation: null,
    },
    candidates,
  };
}

function candidate(id: string, description: string, amount: string, date = '2026-10-01') {
  return {
    id,
    transactionDate: date,
    bookingDate: date,
    valueDate: date,
    amount,
    currency: 'EUR',
    displayDescription: description,
    counterpartyName: null,
  };
}
