import type {Page} from '@playwright/test';
import type {
  BankConnection,
  TestBankTransactionInput,
  UpdateBankAccountRequest,
} from '@wisp/contracts';

import {OCTOBER_NOW} from '../../data/home-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  expect,
  filterPanel,
  home,
  rowParts,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {atLargeText, expectLoaded} from '../../utils/layout';
import {chooseCurrencyElsewhere} from '../../utils/reporting-currency';
import {
  EXAMPLE_IBAN,
  camt053,
  exampleNlIban,
  importStatements,
  statementFile,
} from '../../utils/statement-files';
import {openBankDetails} from '../../utils/transaction-details';
import {filterChip} from '../../utils/transaction-filters';

test.use({timezoneId: 'Europe/Amsterdam'});

const HOLDER = 'A. Example';
const paidAt = (description: string): TestBankTransactionInput[] => [
  {
    amount: '-5.00',
    bookingDate: '2026-10-12',
    description,
    counterpartyName: description,
    category: 'GROCERIES',
  },
];
const account = (shop: string, fields: object = {}) => ({
  name: HOLDER,
  balance: '10.00',
  transactionsFetchedThrough: '2026-10-14',
  transactions: paidAt(shop),
  ...fields,
});

const NAMES = {
  'Example Shop 1': 'Example Bank · A. Example · EUR',
  'Example Shop 2': 'Example Bank · A. Example · USD',
  'Example Shop 3': 'Other Bank · A. Example · Current account',
  'Example Shop 4': 'Other Bank · A. Example · Savings · ••4300',
  'Example Shop 5': 'Other Bank · A. Example · Savings · ••4317',
  'Example Shop 6': 'Holidays',
};

test('an account has one name on Home, its row, the filter, its chip and its details, and accounts with the same name are told apart by bank, then by currency, type and last digits', async ({
  page,
  bankData,
}) => {
  await page.clock.setFixedTime(OCTOBER_NOW);
  await page.setViewportSize({width: 1440, height: 900});
  await bankData({
    bankName: 'Example Bank',
    accounts: [account('Example Shop 1'), account('Example Shop 2', {currency: 'USD'})],
  });
  await bankData({
    bankName: 'Other Bank',
    accounts: [
      account('Example Shop 3', {cashAccountType: 'CACC'}),
      account('Example Shop 4', {
        cashAccountType: 'SVGS',
        iban: exampleNlIban(4300),
      }),
      account('Example Shop 5', {
        cashAccountType: 'SVGS',
        iban: exampleNlIban(4317),
      }),
      account('Example Shop 6', {alias: 'Holidays'}),
    ],
  });
  expect((await chooseCurrencyElsewhere(page, 'EUR')).status()).toBe(200);
  await page.goto('/');
  await expect(home(page).balance.getByRole('listitem')).toHaveCount(5);
  for (const name of Object.values(NAMES).slice(2))
    await expect(home(page).balance.getByText(name, {exact: true})).toBeVisible();

  await page.goto('/transactions');
  await expect(transactionList(page).rows).toHaveCount(6);
  for (const [shop, name] of Object.entries(NAMES))
    await expect(transactionRow(page, shop).account).toHaveText(name);

  const panel = await filterPanel(page).open('Account');
  for (const name of Object.values(NAMES))
    await expect(panel.getByRole('button', {name, exact: true})).toBeVisible();
  await panel.getByRole('button', {name: NAMES['Example Shop 5'], exact: true}).click();
  await panel.getByRole('button', {name: 'Back', exact: true}).click();
  await expect(filterPanel(page).facet('Account')).toHaveText(`Account${NAMES['Example Shop 5']}`);
  await filterPanel(page).close();
  await expect(filterChip(page, NAMES['Example Shop 5'])).toBeVisible();

  await transactionRow(page, 'Example Shop 5').open.click();
  await expect(transactionDetails(page).facts).toHaveText(
    `12 Oct 2026 · ${NAMES['Example Shop 5']}`,
  );
  await openBankDetails(page);
  await expect(transactionDetails(page).bankFact('Account')).toHaveText(NAMES['Example Shop 5']);
});

test('an account keeps that name on Accounts, its panel, the question before removing it and its import reminder, with nothing repeated below it', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const card = {name: HOLDER, bankName: 'Other Bank', iban: exampleNlIban(4317)};
  await bankData({
    statementFiles: true,
    accounts: [
      {...card, cashAccountType: 'CARD', importedAt: '2026-10-01T10:00:00.000Z'},
      {
        ...card,
        cashAccountType: 'SVGS',
        iban: exampleNlIban(4300),
        importedAt: '2026-10-01T10:00:00.000Z',
      },
    ],
  });
  await bankData({
    bankName: 'Example Bank',
    accounts: [account('Example Shop 1', {cashAccountType: 'CARD'})],
  });
  const names = {
    synced: 'Example Bank · A. Example',
    card: 'Other Bank · A. Example · Card',
    savings: 'Other Bank · A. Example · Savings',
  };
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  const row = accounts.account(names.savings);
  await expect(row).toContainText('••4300');
  await expect(row.getByText(/Savings/).filter({visible: true})).toHaveCount(1);
  await expect(accounts.account(names.synced)).toHaveText(/Example Bank\s· A\. Example ?Card/);
  await row.click();
  await expect(accounts.panelName(names.savings)).toBeVisible();
  await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
  await expect(accounts.removal).toContainText(names.savings);

  await page.goto('/settings/notifications');
  const emails = page.getByRole('region', {name: 'Emails'});
  for (const name of [names.card, names.savings])
    await expect(emails.getByRole('switch', {name, exact: true})).toBeVisible();
});

test('accounts imported from statement files show their masked number once, and those given one name are told apart by its last digits', async ({
  page,
  freshAccount: _account,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const {accounts: imported} = await importStatements(
    page.request,
    [EXAMPLE_IBAN, exampleNlIban(4317)].map((iban, index) =>
      statementFile(
        `statement-${index}.xml`,
        camt053({iban, entries: [{amount: '-12.50', day: '2026-03-02', info: 'Example Shop'}]}),
      ),
    ),
  );
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  const unnamed = accounts.account('NL91 ABNA 0417 1643 00');
  await expect(unnamed).toBeVisible();
  await expect(unnamed).not.toContainText('••4300');
  await unnamed.click();
  await expect(accounts.property('Number')).toHaveText('NL** **** **** 4300');

  const connections = (await (
    await page.request.get(`${API_URL}/bank-connections`)
  ).json()) as BankConnection[];
  for (const {id} of imported) {
    const renamed = await page.request.patch(
      `${API_URL}/bank-connections/${connections[0].id}/accounts/${id}`,
      {
        data: {alias: 'Current account'} satisfies UpdateBankAccountRequest,
        headers: APP_ORIGIN_HEADERS,
      },
    );
    expect(renamed.ok()).toBe(true);
  }
  await page.goto('/accounts');
  for (const name of ['Current account · ••4300', 'Current account · ••4317'])
    await expect(accounts.banks.getByText(name, {exact: true})).toBeVisible();
});

const cutChoices = (page: Page) =>
  filterPanel(page)
    .root.getByRole('button', {name: /^Example Joint/})
    .evaluateAll((choices) =>
      choices
        .filter((choice) =>
          [...choice.querySelectorAll('span')].some(
            (part) =>
              part.scrollWidth > part.clientWidth + 1 &&
              getComputedStyle(part).display !== 'inline',
          ),
        )
        .map((choice) => choice.textContent),
    );

for (const width of [320, 390, 1440])
  test(`at ${width}px, also at 150% text, the account filter shows long names that start alike whole`, async ({
    page,
    bankData,
  }) => {
    const names = [
      'Example Joint Household Current Account for Rent and Utilities',
      'Example Joint Household Current Account for Shared Everyday Expenses',
    ];
    await page.clock.setFixedTime(OCTOBER_NOW);
    await page.setViewportSize({width, height: 900});
    await bankData({
      accounts: names.map((alias, index) => account(`Example Shop ${index}`, {alias})),
    });
    await page.goto('/transactions');
    await expect(rowParts(transactionList(page).rows.first()).open).toBeVisible();
    await filterPanel(page).open('Account');
    await expect(filterPanel(page).choice(names[0])).toBeVisible();
    await expectLoaded(page);
    expect(await cutChoices(page)).toEqual([]);
    await atLargeText(page, async () => expect(await cutChoices(page)).toEqual([]));
  });
