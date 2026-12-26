import type {Page} from '@playwright/test';

import {expect, home, test, transactionList} from '../../fixtures';
import {filterChip} from '../../utils/transaction-filters';

test.use({timezoneId: 'Europe/Amsterdam'});

let shown: string[];

const filtersOf = (page: Page) =>
  Object.fromEntries(
    [...new URL(page.url()).searchParams].map(([key, value]) => [
      key,
      JSON.parse(value) as unknown,
    ]),
  );

test.beforeEach(async ({page, bankData}) => {
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactionsFetchedThrough: '2026-08-31',
        transactions: [
          {amount: '-100.00', bookingDate: '2026-07-30', counterpartyName: 'Example Kiosk'},
          {
            amount: '-120.00',
            bookingDate: '2026-08-05',
            counterpartyName: 'Example Market',
            category: 'GROCERIES',
            categoryStatus: 'COMPLETED',
            categorySource: 'AI',
          },
          {amount: '-42.00', bookingDate: '2026-08-19', counterpartyName: 'Example Kiosk'},
          {
            amount: '2000.00',
            bookingDate: '2026-08-20',
            counterpartyName: 'Example Employer',
            category: 'INCOME',
            categoryStatus: 'COMPLETED',
            categorySource: 'AI',
          },
          {amount: '-8.00', bookingDate: '2026-08-21', counterpartyName: 'Example Stall'},
          {
            amount: '-30.00',
            currency: 'CHF',
            bookingDate: '2026-08-22',
            counterpartyName: 'Example Chalet',
          },
          {
            amount: '150.00',
            bookingDate: '2026-08-28',
            counterpartyName: 'Example Friend',
            category: 'INCOME',
            categoryStatus: 'COMPLETED',
            categorySource: 'AI',
          },
        ],
      },
      {
        name: 'Example Second',
        transactionsFetchedThrough: '2026-08-31',
        transactions: [
          {
            amount: '75.00',
            bookingDate: '2026-08-06',
            counterpartyName: 'Example Refund',
            category: 'INCOME',
            categoryStatus: 'COMPLETED',
            categorySource: 'AI',
          },
        ],
      },
      {
        name: 'Example Third',
        transactionsFetchedThrough: '2026-08-31',
        transactions: [
          {
            amount: '60.00',
            bookingDate: '2026-08-07',
            counterpartyName: 'Example Refund',
            category: 'INCOME',
            categoryStatus: 'COMPLETED',
            categorySource: 'AI',
          },
        ],
      },
      {
        name: 'Example Hidden',
        hidden: true,
        transactionsFetchedThrough: '2026-08-31',
        transactions: [
          {
            amount: '900.00',
            bookingDate: '2026-08-08',
            counterpartyName: 'Example Lottery',
            category: 'INCOME',
            categoryStatus: 'COMPLETED',
            categorySource: 'AI',
          },
          {amount: '-500.00', bookingDate: '2026-08-09', counterpartyName: 'Example Boat'},
        ],
      },
    ],
  });
  shown = bankAccounts.map(({id}) => id);
  await page.clock.setFixedTime(new Date('2026-10-01T12:00:00.000Z'));
});

const AUGUST = {from: '2026-08-01', to: '2026-08-31'};

for (const {accounts, chosen, figures, totals} of [
  {
    accounts: 'no chosen accounts',
    chosen: () => undefined,
    figures: ['€170.00', '€2,285.00', '€2,115.00'],
    totals: [
      '4 transactions · Spent €170.00',
      '4 transactions · Received €2,285.00',
      '8 transactions · Left over +€2,115.00',
    ],
  },
  {
    accounts: 'two chosen accounts',
    chosen: () => shown.slice(0, 2),
    figures: ['€170.00', '€2,225.00', '€2,055.00'],
    totals: [
      '4 transactions · Spent €170.00',
      '3 transactions · Received €2,225.00',
      '7 transactions · Left over +€2,055.00',
    ],
  },
] as const)
  test(`with ${accounts}, each of Home’s figures opens its dates and flow, and Transactions totals the same`, async ({
    page,
  }) => {
    const bankAccountIds = chosen();
    const {figure, flow} = home(page);
    const links = [figure, flow('Income'), flow('Left over')];
    for (const [index, cashFlows] of [['SPENDING'], ['INCOME'], ['SPENDING', 'INCOME']].entries()) {
      await page.goto(
        `/${bankAccountIds ? `?accounts=${encodeURIComponent(JSON.stringify(bankAccountIds))}` : ''}`,
      );
      await expect(links[index]).toContainText(figures[index]);
      await links[index].click();
      await expect(page).toHaveURL(/\/transactions\?/);
      const filters = filtersOf(page);
      expect({
        ...filters,
        bankAccountIds: [...((filters.bankAccountIds as string[]) ?? [])].sort(),
      }).toEqual({
        date: AUGUST,
        cashFlows: expect.arrayContaining(cashFlows) as unknown,
        bankAccountIds: [...(bankAccountIds ?? [])].sort(),
      });
      await expect(transactionList(page).summary).toContainText(totals[index]);
    }
  });

test('a category’s total in a month matches its transactions in Transactions', async ({page}) => {
  await page.goto('/trends?period=2026-08-01');
  const row = page
    .getByRole('region', {name: 'By category'})
    .getByRole('listitem')
    .filter({hasText: 'Uncategorized'})
    .getByRole('link');
  await expect(row).toContainText('€50');
  await row.click();
  await page.getByRole('link', {name: 'Open in Transactions'}).click();
  await expect(page).toHaveURL(/\/transactions/);
  expect(filtersOf(page)).toEqual({
    date: AUGUST,
    cashFlows: ['SPENDING'],
    categories: ['UNCATEGORIZED'],
  });
  const list = transactionList(page);
  await expect(list.rows).toHaveCount(3);
  await expect(list.summary).toContainText('3 transactions · Spent €50.00');
  await expect(list.missingAmounts).toHaveText("1 transaction isn't included in EUR totals");
});

test('an income source in a month matches its transactions in Transactions', async ({page}) => {
  await page.goto('/trends?tab=cash&period=2026-08-01');
  const source = page
    .getByRole('region', {name: /^Where your money went/})
    .getByRole('link', {name: /Example Employer/});
  await expect(source).toContainText('€2,000');
  await source.click();
  await expect(page).toHaveURL(/\/transactions/);
  const search = new URL(page.url()).searchParams;
  expect(search.get('merchantGroup')).toBeTruthy();
  expect(JSON.parse(search.get('cashFlows')!)).toEqual(['INCOME']);
  await expect(filterChip(page, 'Example Employer')).toBeVisible();
  const list = transactionList(page);
  await expect(list.rows).toHaveCount(1);
  await expect(list.summary).toHaveText('1 transaction · Received €2,000.00');
});
