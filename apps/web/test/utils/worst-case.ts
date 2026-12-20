import type {Page} from '@playwright/test';
import {
  type BankTransactionReviewCounts,
  type TestBankDataRequest,
  type TestBankDataResponse,
  type UpdateBankAccountRequest,
} from '@wisp/contracts';

import {worstCaseBank} from '../data/transaction-worst-case.data';
import {API_URL, expect, APP_ORIGIN_HEADERS as headers} from '../fixtures';
import {fulfillJson} from './api-mocks';

export async function seedWorstCase(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
  request: TestBankDataRequest = worstCaseBank(),
) {
  const data = await bankData(request);
  const [, , closed] = data.bankAccounts;
  if (closed) {
    const hide = await page.request.patch(
      `${API_URL}/bank-connections/${data.connectionId}/accounts/${closed.id}`,
      {headers, data: {isHidden: true} satisfies UpdateBankAccountRequest},
    );
    expect(hide.status()).toBe(200);
  }
  return data;
}

export async function overWaitingLimit(page: Page) {
  await page.route('**/bank-transactions/review-counts', async (route) => {
    const response = await route.fetch();
    const counts = (await response.json()) as BankTransactionReviewCounts;
    await fulfillJson<BankTransactionReviewCounts>(
      route,
      {...counts, waiting: 52840, waitingUntil: '2027-10-28'},
      response,
    );
  });
}
