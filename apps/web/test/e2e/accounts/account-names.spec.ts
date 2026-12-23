import type {Page} from '@playwright/test';
import type {TestBankTransactionInput} from '@wisp/contracts';

import {OCTOBER_NOW} from '../../data/home-bank-data.data';
import {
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
        maskedIdentifier: 'NL** **** **** 4300',
      }),
      account('Example Shop 5', {
        cashAccountType: 'SVGS',
        maskedIdentifier: 'NL** **** **** 4317',
      }),
      account('Example Shop 6', {alias: 'Holidays'}),
    ],
  });
  await page.goto('/');
  await expect(home(page).balance.getByRole('listitem')).toHaveCount(6);
  for (const name of Object.values(NAMES))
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
