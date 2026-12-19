import type {Page, Route} from '@playwright/test';
import {BankTransaction, BankTransactionRecurring} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {createBankTransaction} from '../../data/bank-transaction.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {chooseCategory, transactionDetails} from '../../utils/transaction-details';

const ID = '00000000-0000-4000-8000-000000000851';
const OLDER_ID = '00000000-0000-4000-8000-000000000852';
const transaction: BankTransaction = createBankTransaction({
  id: ID,
  displayDescription: 'Example Subscription',
  description: 'EXAMPLE SUBSCRIPTION PAYMENT REFERENCE 0042',
  counterpartyName: null,
  transactionDate: '2026-10-29',
  bookingDate: '2026-10-30',
  valueDate: '2026-10-30',
  amount: '-12.99',
  currency: 'EUR',
  creditDebitIndicator: 'DBIT',
  direction: 'EXPENSE',
  transactionType: 'CARD_PAYMENT',
  transactionStatus: 'BOOK',
  referenceNumber: 'EXAMPLE-0042',
  bankName: 'Example Bank',
  bankCountry: 'NL',
  bankAccountName: 'Everyday',
  category: 'ENTERTAINMENT',
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
  categoryConfidence: null,
  cashFlowTreatment: 'EXPENSE',
});
const series: BankTransactionRecurring = {
  key: 'a'.repeat(32),
  cadence: 'MONTHLY',
  status: 'ACTIVE',
  nextExpectedDate: '2026-11-29',
  payments: [
    {
      id: ID,
      transactionDate: '2026-10-29',
      bookingDate: '2026-10-30',
      amount: '-12.99',
      currency: 'EUR',
    },
    {
      id: OLDER_ID,
      transactionDate: '2026-09-29',
      bookingDate: '2026-09-30',
      amount: '-11.49',
      currency: 'EUR',
    },
    {
      id: '00000000-0000-4000-8000-000000000853',
      transactionDate: '2026-08-29',
      bookingDate: '2026-08-30',
      amount: '-12.99',
      currency: 'EUR',
    },
  ],
};

const seriesRows = series.payments.map((payment) =>
  createBankTransaction({
    ...transaction,
    ...payment,
    date: payment.transactionDate,
    valueDate: payment.bookingDate,
  }),
);

function listOf(route: Route, rows: BankTransaction[]) {
  if (route.request().isNavigationRequest()) return route.continue();
  const filter = new URL(route.request().url()).searchParams.get('filter[recurringSeriesKey]');
  const transactions = filter === series.key ? seriesRows : rows;
  return fulfillJson(route, {transactions, total: transactions.length});
}

async function mockDetails(page: Page) {
  await mockJson(
    page,
    '**/accounts/me',
    createAccount({
      id: '00000000-0000-4000-8000-000000000850',
      name: 'Example Owner',
      email: 'user@example.com',
    }),
  );
  await page.route('**/bank-transactions?**', (route) => listOf(route, [transaction]));
  await mockJson(page, `**/bank-transactions/${ID}`, transaction);
}

for (const width of [390, 1440]) {
  test.describe(`a recurring payment's details at ${width}px`, () => {
    test.use({
      storageState: {cookies: [], origins: []},
      viewport: {width, height: 844},
      timezoneId: 'Europe/Amsterdam',
    });

    test('link to its recurring payment, and drop the link once a correction takes it out of the series', async ({
      page,
    }) => {
      await page.clock.install({time: new Date('2026-11-02T12:00:00+01:00')});
      await mockDetails(page);
      let saved = {...transaction};
      let recurring: BankTransactionRecurring | null = {...series};
      await page.route('**/bank-transactions?**', (route) => listOf(route, [saved]));
      await page.route(`**/bank-transactions/${ID}`, (route) => fulfillJson(route, saved));
      await page.route(`**/bank-transactions/${ID}/recurring?**`, (route) => {
        expect(new URL(route.request().url()).searchParams.get('asOf')).toBe('2026-11-02');
        return fulfillJson(route, recurring);
      });
      await mockJson(page, `**/bank-transactions/${ID}/category-impact?**`, {
        action: null,
        category: null,
        transactions: [],
        total: 0,
      });
      await page.route(`**/bank-transactions/${ID}/category`, async (route) => {
        saved = {...saved, category: 'SHOPPING', categorySource: 'MANUAL'};
        recurring = null;
        await fulfillJson(route, saved);
      });

      await page.goto(`/transactions?transactionId=${ID}`);
      const details = transactionDetails(page);
      const link = details.getByTestId('recurring-series');
      await expect(link).toContainText('Recurring payment');
      await expect(link).toContainText('Monthly · Next expected 29 Nov 2026');
      await expect(link).toHaveAttribute('href', new RegExp(`/upcoming\\?series=${series.key}`));

      await chooseCategory(details, 'Shopping');
      await details.getByRole('button', {name: 'Update 1 transaction'}).click();
      await expect(details.getByTestId('transaction-category')).toContainText('Shopping');
      await expect(link).toBeHidden();
    });
  });
}
