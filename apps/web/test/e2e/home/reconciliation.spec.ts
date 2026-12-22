import {expect, test, transactionList} from '../../fixtures';
import {filterChip} from '../../utils/transaction-filters';

test.use({timezoneId: 'Europe/Amsterdam'});

test.beforeEach(async ({page, bankData}) => {
  await bankData({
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
            amount: '150.00',
            bookingDate: '2026-08-28',
            counterpartyName: 'Example Friend',
            category: 'INCOME',
            categoryStatus: 'COMPLETED',
            categorySource: 'AI',
          },
        ],
      },
    ],
  });
  await page.clock.setFixedTime(new Date('2026-10-01T12:00:00.000Z'));
});

test('a category’s total in a month matches its transactions in Transactions', async ({page}) => {
  await page.goto('/trends?period=2026-08');
  const row = page
    .getByRole('region', {name: 'By category'})
    .getByRole('listitem')
    .filter({hasText: 'Uncategorized'})
    .getByRole('link');
  await expect(row).toContainText('€50');
  await row.click();
  await page.getByRole('link', {name: 'Open in Transactions'}).click();
  await expect(page).toHaveURL(/\/transactions/);
  const search = new URL(page.url()).searchParams;
  expect(JSON.parse(search.get('categories')!)).toEqual(['UNCATEGORIZED']);
  expect(JSON.parse(search.get('cashFlows')!)).toEqual(['SPENDING']);
  const list = transactionList(page);
  await expect(list.rows).toHaveCount(2);
  await expect(list.summary).toHaveText('2 transactions · Spent €50.00');
});

test('an income source in a month matches its transactions in Transactions', async ({page}) => {
  await page.goto('/trends?tab=cash&period=2026-08');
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
