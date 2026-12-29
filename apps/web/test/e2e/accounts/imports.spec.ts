import type {Locator, Page} from '@playwright/test';
import type {
  BankConnection,
  SetBankAccountBalanceRequest,
  UpdateBankAccountRequest,
} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  addDataPage,
  expect,
  settingsDialog,
  test,
} from '../../fixtures';
import {errorReply} from '../../utils/api-mocks';
import {panelRow} from '../../utils/bank-connections';
import {skipClock} from '../../utils/clock';
import {expectCurrencyInside, expectInsideViewport} from '../../utils/file-import';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {
  EXAMPLE_IBAN,
  OTHER_IBAN,
  type Statement,
  camt053,
  importStatements,
  statementFile,
} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';

const CARD_IBAN = 'GB82WEST12345698765432';

const statement = (name: string, ...statements: Statement[]) =>
  statementFile(name, camt053(...statements));

const shopping = (day: string, amount = '-12.50') => ({amount, day, info: `Example Shop ${day}`});

async function importAs(page: Page, alias: string, file: ReturnType<typeof statement>) {
  const {accounts} = await importStatements(page.request, [file]);
  const connections = (await (
    await page.request.get(`${API_URL}/bank-connections`)
  ).json()) as BankConnection[];
  const connectionId = connections.find(({provider}) => provider === 'file')!.id;
  const accountId = accounts[0].id;
  const named = await page.request.patch(
    `${API_URL}/bank-connections/${connectionId}/accounts/${accountId}`,
    {data: {alias} satisfies UpdateBankAccountRequest, headers: APP_ORIGIN_HEADERS},
  );
  expect(named.ok()).toBe(true);
  return {connectionId, accountId};
}

const importRows = (scope: Page | Locator) =>
  scope.getByRole('region', {name: 'Imports'}).getByRole('listitem').getByRole('button');

const balanceSource = (panel: Locator) =>
  panel.getByRole('paragraph').filter({hasText: /^(From your statement|Entered|No balance yet)/});

test.describe('imports in Settings and on Accounts', () => {
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test('Settings › Data lists every import newest first and opens one, naming the accounts it went to', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{iban: EXAMPLE_IBAN, alias: 'Example Current'}]});
    await bankData({
      statementFiles: true,
      accounts: Array.from({length: 18}, (_, index) => {
        const day = `2026-09-${String(index + 2).padStart(2, '0')}`;
        return {
          name: `Example Older ${index + 1}`,
          importedAt: `${day}T08:00:00.000Z`,
          transactions: [{amount: '-12.50', bookingDate: day, description: `Example Shop ${day}`}],
        };
      }),
    });
    const first = statement('first.xml', {entries: [shopping('2026-09-01')]});
    await importStatements(page.request, [first]);
    await importStatements(page.request, [first]);
    await importStatements(page.request, [
      statement('current.xml', {entries: [shopping('2026-10-01'), shopping('2026-10-02')]}),
      statement('card.xml', {
        iban: OTHER_IBAN,
        entries: [shopping('2026-10-03'), shopping('2026-10-04'), shopping('2026-10-05')],
      }),
    ]);
    await page.goto('/settings/data');

    const rows = importRows(page);
    await expect(rows).toHaveCount(21);
    await expect(rows.nth(1)).toContainText('1 file · nothing new');
    await expect(rows.nth(1)).toContainText('Today');
    await expect(rows).toContainText([
      '2 files · 5 newToday',
      '1 file · nothing newToday',
      '1 file · 1 newToday',
      ...Array.from(
        {length: 18},
        (_, index) => new RegExp(`${19 - index} Sep( 2026)? · Example Older ${18 - index}`),
      ),
    ]);

    await rows.first().click();
    const summary = addDataPage(page).showing('Statements imported');
    const wentTo = summary.getByRole('list', {name: 'Went to'}).getByRole('listitem');
    await expect(wentTo).toHaveCount(2);
    await expect(wentTo.nth(0)).toContainText('Example Current');
    await expect(wentTo.nth(1)).toContainText('New account · EUR · Unknown bank');
    await expectNoHorizontalOverflow(page);
    await addDataPage(page).leave();
  });

  test('Settings › Data removes an import after confirming, naming what it takes, also on a second try', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{iban: EXAMPLE_IBAN, alias: 'Example Current'}]});
    const first = statement('first.xml', {entries: [shopping('2026-09-01')]});
    await importStatements(page.request, [first]);
    await importStatements(page.request, [first]);
    const newest = await importStatements(page.request, [
      statement('current.xml', {entries: [shopping('2026-10-01'), shopping('2026-10-02')]}),
      statement('card.xml', {
        iban: OTHER_IBAN,
        entries: [shopping('2026-10-03'), shopping('2026-10-04'), shopping('2026-10-05')],
      }),
    ]);
    await errorReply(page, `**/bank-imports/${newest.id}`, {
      method: 'DELETE',
      times: 1,
      body: {statusCode: 500, message: 'Internal server error'},
    });
    await page.goto('/settings/data');

    const rows = importRows(page);
    await expect(rows).toHaveCount(3);
    await rows.first().click();
    const summary = addDataPage(page).showing('Statements imported');
    await summary.getByRole('button', {name: 'Delete import'}).click();
    const confirm = addDataPage(page).showing('Delete this import?');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(
      "This deletes the 5 transactions it added, and any changes you made to them. Any that bank sync has picked up since then are kept. This can't be undone.",
    );
    await expect(
      confirm.getByRole('list', {name: 'Deleted too'}).getByRole('listitem'),
    ).toHaveCount(1);
    await confirm.getByRole('button', {name: 'Delete import'}).click();
    const again = confirm.getByRole('button', {name: 'Try again'});
    await expect(confirm.getByText("Couldn't delete the import. Try again.")).toBeVisible();
    await expect(again).toBeFocused();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await again.click();
    await expect(page.getByText('Import deleted')).toBeVisible();
    await expect(confirm).toBeHidden();
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('1 file · nothing new');
    await expect(rows.filter({hasText: '2 files · 5 new'})).toHaveCount(0);
  });

  test('removing an import that is already gone says so and drops it from the list', async ({
    page,
    freshAccount: _account,
  }) => {
    const gone = await importStatements(page.request, [
      statement('current.xml', {entries: [shopping('2026-10-01')]}),
    ]);
    await page.goto('/settings/data');
    await importRows(page).first().click();
    await addDataPage(page)
      .showing('Statement imported')
      .getByRole('button', {name: 'Delete import'})
      .click();
    const removed = await page.request.delete(`${API_URL}/bank-imports/${gone.id}`, {
      headers: APP_ORIGIN_HEADERS,
    });
    expect(removed.ok()).toBe(true);
    const confirm = addDataPage(page).showing('Delete this import?');
    await confirm.getByRole('button', {name: 'Delete import'}).click();

    const notFound = toasts(page).filter({hasText: "Couldn't find this import"});
    await expect(notFound).toContainText('It may already have been deleted.');
    expect(await countAfterToasts(page, notFound)).toBe(1);
    await expect(confirm).toBeHidden();
    await expect(importRows(page)).toHaveCount(0);
  });

  test("an import's summary opens its possible duplicates", async ({page, bankData}) => {
    await bankData({
      bankName: 'Example Bank',
      accounts: [
        {
          name: 'Example Holder',
          iban: EXAMPLE_IBAN,
          cashAccountType: 'CACC',
          transactions: [
            {
              amount: '-23.40',
              bookingDate: '2026-10-01',
              description: 'Example Grocer',
              entryReference: 'BANK-1',
            },
            {
              amount: '-23.40',
              bookingDate: '2026-10-03',
              description: 'Example Grocer Outlet',
              entryReference: 'BANK-2',
            },
            {
              amount: '12.00',
              bookingDate: '2026-10-02',
              description: 'Example Refund',
              entryReference: 'BANK-3',
            },
          ],
        },
      ],
    });
    await importStatements(page.request, [
      statement('statement.xml', {
        entries: [
          {amount: '-23.40', day: '2026-10-01', info: 'Example Grocer', reference: 'FILE-1'},
          {amount: '12.00', day: '2026-10-02', info: 'Example Refund', reference: 'FILE-2'},
        ],
      }),
    ]);
    await page.goto('/settings/data');

    await importRows(page).click();
    await addDataPage(page)
      .root.getByRole('button', {name: /^2 possible duplicates/})
      .click();
    await expect(addDataPage(page).heading('Is this the same payment?')).toBeVisible();
  });

  test("an import's summary opens the account it went to and closes", async ({
    page,
    freshAccount: _account,
  }) => {
    await importStatements(page.request, [
      statement('card.xml', {iban: CARD_IBAN, entries: [shopping('2026-10-03')]}),
    ]);
    await page.goto('/settings/data');

    await importRows(page).click();
    const dialog = addDataPage(page).root;
    const account = dialog.getByRole('list', {name: 'Went to'}).getByRole('link');
    const [name] = (await account.innerText()).split('\n');
    await account.click();
    await expect(page).toHaveURL(/\/accounts\?accountId=[\w-]+$/);
    await expect(accountsPage(page).panel.getByRole('heading', {name})).toBeVisible();
    await expect(dialog).toBeHidden();
    await page.goBack();
    await expect(addDataPage(page).heading('Statement imported')).toBeVisible();
  });

  test("each import's summary opens with its own lists folded", async ({page, bankData}) => {
    await bankData({
      bankName: 'Example Bank',
      accounts: [
        {
          name: 'Example Holder',
          iban: EXAMPLE_IBAN,
          syncCoveredFrom: '2026-05-01',
          syncCoveredThrough: '2026-07-31',
        },
      ],
    });
    await importStatements(page.request, [
      statement('card.xml', {iban: CARD_IBAN, entries: [shopping('2026-10-03')]}),
    ]);
    await importStatements(page.request, [
      statement('june.xml', {
        opening: '100.00',
        closing: '50.00',
        entries: [
          {amount: '-5.00', day: '2026-06-02', info: 'Round-up', counterparty: 'Example Pocket'},
          {amount: '-30.00', day: '2026-06-03', info: 'Example Fee'},
          {amount: '-5.00', day: '2026-06-09', info: 'Round-up', counterparty: 'Example Pocket'},
          {amount: '-10.00', day: '2026-06-16', info: 'Top-up', counterparty: 'example pocket'},
        ],
      }),
    ]);
    await page.goto('/settings/data');
    const rows = importRows(page);
    const dialog = addDataPage(page).root;

    await rows.nth(0).click();
    await dialog.getByRole('button', {name: '4 rows not added'}).click();
    await expect(dialog).toContainText("so they weren't added");
    await addDataPage(page).leave();

    await rows.nth(1).click();
    await expect(dialog.getByRole('list', {name: 'Went to'})).toBeVisible();
    await expect(dialog.getByRole('button', {name: /rows? not added$/})).toHaveCount(0);
  });

  test('an open import closes once the list no longer has it, as after a removal in another tab', async ({
    page,
    freshAccount: _account,
  }) => {
    const {id} = await importStatements(page.request, [
      statement('card.xml', {iban: CARD_IBAN, entries: [shopping('2026-10-03')]}),
    ]);
    await page.clock.install();
    await page.goto('/settings/data');

    await importRows(page).filter({hasText: '1 file · 1 new'}).click();
    const summary = addDataPage(page).showing('Statement imported');
    await expect(summary).toBeVisible();
    const removed = await page.request.delete(`${API_URL}/bank-imports/${id}`, {
      headers: APP_ORIGIN_HEADERS,
    });
    expect(removed.ok()).toBe(true);
    await skipClock(page, '10:00');
    const reread = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/bank-imports',
    );
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await reread;
    await expect(summary).toBeHidden();
    await expect(importRows(page)).toHaveCount(0);
    const imports = page.getByRole('region', {name: 'Imports'});
    await expect(imports).toContainText(
      'No imports yet. Import a statement file from your bank to add its transactions.',
    );
    await settingsDialog(page).root.getByRole('button', {name: 'Import a file'}).click();
    await expect(addDataPage(page).root).toBeVisible();
  });

  test("an account's panel lists only the imports that wrote to it, removable from their summary, with the next file to import", async ({
    page,
    freshAccount: _account,
  }) => {
    await importAs(
      page,
      'Example Card',
      statement('september.xml', {iban: CARD_IBAN, entries: [shopping('2026-09-30')]}),
    );
    await importStatements(page.request, [
      statement('october.xml', {
        iban: CARD_IBAN,
        opening: '322.50',
        closing: '310.00',
        entries: [shopping('2026-10-30')],
      }),
    ]);
    await importStatements(page.request, [
      statement('other.xml', {iban: OTHER_IBAN, entries: [shopping('2026-10-31')]}),
    ]);
    await page.goto('/accounts');

    const accounts = accountsPage(page);
    await accounts.account('Example Card').click();
    const panel = accounts.panel;
    await expect(panel.getByRole('heading', {name: 'Example Card'})).toBeVisible();
    await expect(balanceSource(panel)).toContainText('From your statement of 30 Oct');
    const imports = panel.getByRole('region', {name: 'Imports'});
    await expect(importRows(panel)).toHaveCount(2);
    await expect(imports.getByRole('button', {name: 'Import a newer file'})).toBeVisible();

    await importRows(panel).first().click();
    await addDataPage(page).root.getByRole('button', {name: 'Delete import'}).click();
    await addDataPage(page)
      .showing('Delete this import?')
      .getByRole('button', {name: 'Delete import'})
      .click();
    await expect(page.getByText('Import deleted')).toBeVisible();
    await expect(importRows(panel)).toHaveCount(1);
    await expect(importRows(panel)).toContainText('1 file · 1 new');
    await expect(balanceSource(panel)).toContainText('No balance yet');
  });

  const importWallet = (page: Page) =>
    importAs(
      page,
      'Example Wallet',
      statement('wallet.xml', {iban: CARD_IBAN, entries: [shopping('2026-10-29')]}),
    );

  async function importSavingsWithBalance(page: Page) {
    const savings = await importAs(
      page,
      'Example Savings',
      statement('savings.xml', {iban: OTHER_IBAN, entries: [shopping('2026-10-29')]}),
    );
    const stated = await page.request.put(
      `${API_URL}/bank-connections/${savings.connectionId}/accounts/${savings.accountId}/balance`,
      {
        data: {amount: '-42.10'} satisfies SetBankAccountBalanceRequest,
        headers: APP_ORIGIN_HEADERS,
      },
    );
    expect(stated.ok()).toBe(true);
    return savings;
  }

  function balancePanel(page: Page) {
    const saved: string[] = [];
    page.on('request', (request) => {
      if (request.method() === 'PUT' && request.url().endsWith('/balance'))
        saved.push((request.postDataJSON() as SetBankAccountBalanceRequest).amount);
    });
    const accounts = accountsPage(page);
    return {
      accounts,
      saved,
      balance: accounts.panel.getByText(/€[\d,.]+$/).first(),
      source: balanceSource(accounts.panel),
      dialog: page.getByRole('dialog', {name: /^(Add|Edit) balance$/}),
    };
  }

  test("imported accounts show the balance they have, and a statement's panel says it comes from that statement", async ({
    page,
    freshAccount: _account,
  }) => {
    await importWallet(page);
    await importSavingsWithBalance(page);
    await importAs(
      page,
      'Example Statement',
      statement('statement.xml', {
        iban: EXAMPLE_IBAN,
        opening: '322.50',
        closing: '310.00',
        entries: [shopping('2026-10-30')],
      }),
    );
    const {accounts, balance, source} = balancePanel(page);
    await page.goto('/accounts');
    await expect(accounts.account('Example Wallet')).not.toContainText('€');
    await expect(accounts.account('Example Savings')).toContainText('-€42.10');
    await expect(accounts.account('Example Statement')).toContainText('€310.00');

    await accounts.account('Example Statement').click();
    await expect(balance).toContainText('€310.00');
    await expect(source).toHaveText('From your statement of 30 OctEdit');
  });

  test('an entered balance says when it was entered, and Cancel in its Edit dialog leaves it as it was', async ({
    page,
    freshAccount: _account,
  }) => {
    const savings = await importSavingsWithBalance(page);
    const {saved, balance, source, dialog} = balancePanel(page);
    await page.goto(`/accounts?accountId=${savings.accountId}`);
    await expect(balance).toContainText('-€42.10');
    await expect(source).toContainText(/^Entered \d{1,2} [A-Z][a-z]{2}/);
    const editSavings = source.getByRole('button', {name: 'Edit balance of Example Savings'});
    await expect(editSavings).toHaveText('Edit');
    await editSavings.click();
    await expect(dialog.getByRole('heading', {name: 'Edit balance'})).toBeVisible();
    await expect(dialog.getByLabel('Balance of Example Savings today')).toHaveValue('-42.10');
    await dialog.getByRole('button', {name: 'Cancel'}).click();
    await expect(dialog).toBeHidden();
    expect(saved).toEqual([]);
  });

  test('adds a balance to an imported account in a dialog with the field above Cancel and Save', async ({
    page,
    freshAccount: _account,
  }) => {
    const wallet = await importWallet(page);
    const {saved, balance, source, dialog} = balancePanel(page);
    await page.goto(`/accounts?accountId=${wallet.accountId}`);
    await expect(source).toContainText('No balance yet');
    const addWallet = source.getByRole('button', {name: 'Add balance of Example Wallet'});
    await expect(addWallet).toHaveText('Add balance');
    await addWallet.click();
    await expect(dialog.getByRole('heading', {name: 'Add balance'})).toBeVisible();
    await expect(
      dialog.getByText('Earlier balances are worked out from your transactions.'),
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
    expect(saved).toEqual(['99.5']);
    await expect(balance).toContainText('€99.50');
    await expect(source).toContainText(/^Entered \d{1,2} [A-Z][a-z]{2}/);
    await expect(
      source.getByRole('button', {name: 'Edit balance of Example Wallet'}),
    ).toBeVisible();
  });

  test('on a phone, edits an entered balance in a dialog with Save above Cancel, and Enter saves it', async ({
    page,
    freshAccount: _account,
  }) => {
    const savings = await importSavingsWithBalance(page);
    const {saved, balance, source, dialog} = balancePanel(page);
    await page.setViewportSize({width: 390, height: 844});
    await page.goto(`/accounts?accountId=${savings.accountId}`);
    await source.getByRole('button', {name: 'Edit balance of Example Savings'}).click();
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
    expect(saved).toEqual(['-40.00']);
    await expect(balance).toContainText('-€40.00');
  });

  test('shows imported-files accounts with no consent, sync or reconnecting', async ({
    page,
    bankData,
  }) => {
    await bankData({
      bankName: 'Example Bank',
      accounts: [{iban: EXAMPLE_IBAN, alias: 'Example Current'}],
    });
    const card = await importAs(
      page,
      'Example Card',
      statement('card.xml', {iban: CARD_IBAN, entries: [shopping('2026-10-30')]}),
    );
    await page.clock.setFixedTime(new Date('2026-11-05T12:00:00Z'));
    const refreshes: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/refresh')) refreshes.push(request.url());
    });
    await page.goto('/accounts');

    const accounts = accountsPage(page);
    const bank = accounts.bank('Unknown bank');
    await expect(bank).toContainText('Imported · up to 30 Oct');
    await expect(bank.getByRole('button', {name: /Reconnect|Import/})).toHaveCount(0);
    await expect(page.getByRole('button', {name: /needs? attention$/})).toHaveCount(0);

    await accounts.account('Example Card').click();
    const panel = accounts.panel;
    await expect(panelRow(panel, 'Status')).toContainText('Imported · up to 30 Oct');
    await expect(panel.getByRole('combobox', {name: 'Bank'})).toHaveText('Choose a bank');
    await expect(
      panel
        .getByRole('region', {name: 'Imports'})
        .getByRole('button', {name: 'Import a newer file'}),
    ).toBeVisible();
    await expect(panel.getByRole('term').filter({hasText: 'Access until'})).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Reconnect'})).toHaveCount(0);
    await expect(panel.getByRole('button', {name: 'Delete account'})).toBeVisible();
    expect(refreshes.filter((url) => url.includes(card.connectionId))).toEqual([]);
  });

  test('a statement-file account without imports offers its first file and lists no transactions', async ({
    page,
    bankData,
  }) => {
    await bankData({statementFiles: true, accounts: [{alias: 'Example Card'}]});
    await page.goto('/accounts');

    const accounts = accountsPage(page);
    await accounts.account('Example Card').click();
    const panel = accounts.panel;
    const imports = panel.getByRole('region', {name: 'Imports'});
    await expect(imports).toContainText('No imports yet');
    await expect(imports.getByRole('button', {name: 'Import a file'})).toBeVisible();
    const transactions = panel.getByRole('region', {name: 'Transactions'});
    await expect(transactions).toContainText('No transactions yet');
    await expect(transactions.getByRole('link', {name: 'All'})).toHaveCount(0);
  });
});
