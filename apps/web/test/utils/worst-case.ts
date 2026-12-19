import type {Page} from '@playwright/test';
import {
  type BankTransactionReviewCounts,
  type TestBankDataRequest,
  type TestBankDataResponse,
  type UpdateBankAccountRequest,
} from '@wisp/contracts';

import {worstCaseBank} from '../data/transaction-worst-case.data';
import {API_URL, expect, APP_ORIGIN_HEADERS as headers} from '../fixtures';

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
    const counts = (await (await route.fetch()).json()) as BankTransactionReviewCounts;
    await route.fulfill({
      json: {
        ...counts,
        waiting: 52840,
        waitingUntil: '2027-10-28',
      } satisfies BankTransactionReviewCounts,
    });
  });
}
