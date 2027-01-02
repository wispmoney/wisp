import type {Page} from '@playwright/test';
import type {
  ReportingCurrencyUpdateRequest,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS} from '../fixtures';

export function chooseCurrencyElsewhere(page: Page, currency: string) {
  return page.request.put(`${API_URL}/reporting-currency`, {
    data: {currency} satisfies ReportingCurrencyUpdateRequest,
    headers: APP_ORIGIN_HEADERS,
  });
}

export const CURRENCY_QUESTION = 'Which currency should totals use?';

export type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

export const todayInAmsterdam = () =>
  new Date().toLocaleDateString('sv-SE', {timeZone: 'Europe/Amsterdam'});

export function accountIn(currency: string, spends = 1) {
  return {
    name: `Example ${currency} account`,
    currency,
    transactions: Array.from({length: spends}, () => ({
      amount: '-12.99',
      bookingDate: todayInAmsterdam(),
      currency,
      description: 'Example Shop',
    })),
  };
}

export const connectIn = (bankData: BankData, bankName: string, currency: string, spends = 1) =>
  bankData({bankName, accounts: [accountIn(currency, spends)]});
