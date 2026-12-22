import type {Page} from '@playwright/test';
import type {
  BankTransactionRecurring,
  ReportingCurrencyUpdateRequest,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {payments} from '../data/recurring-bank-data.data';
import {API_URL, APP_ORIGIN_HEADERS, expect} from '../fixtures';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const MONTHS = 6;

function monthlyDates(now: Date) {
  const day = Math.min(now.getUTCDate(), 28);
  return Array.from({length: MONTHS}, (_, index) =>
    new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth() - index, day))
      .toISOString()
      .slice(0, 10),
  );
}

export async function openedPaymentPath(
  page: Page,
  seriesPaymentId: string,
  transactionId: string,
  asOf: string,
) {
  const response = await page.request.get(
    `${API_URL}/bank-transactions/${seriesPaymentId}/recurring?asOf=${asOf}`,
  );
  const {key} = (await response.json()) as BankTransactionRecurring;
  return `/upcoming?series=${key}&payment=${transactionId}`;
}

export async function paymentPath(
  page: Page,
  bankData: BankData,
  transactionId: string,
  now = new Date(),
) {
  const asOf = now.toISOString().slice(0, 10);
  const chosen = await page.request.put(`${API_URL}/reporting-currency`, {
    data: {currency: 'EUR'} satisfies ReportingCurrencyUpdateRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(chosen.status()).toBe(200);
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactionsFetchedThrough: new Date(now.getTime() + 86_400_000).toISOString().slice(0, 10),
        transactions: payments(
          'Example Landlord',
          'HOUSING_AND_UTILITIES',
          monthlyDates(now).map((date) => [date, '-1150.00']),
        ),
      },
    ],
  });
  return openedPaymentPath(page, bankAccounts[0].transactionIds[0], transactionId, asOf);
}
