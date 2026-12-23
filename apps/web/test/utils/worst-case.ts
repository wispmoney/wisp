import type {Locator, Page} from '@playwright/test';
import {
  type BankTransactionReviewCounts,
  type TestBankDataRequest,
  type TestBankDataResponse,
  type UpdateBankAccountRequest,
} from '@wisp/contracts';

import {TODAY} from '../data/test-bank-data.data';
import {
  CAFE,
  WORST_DAYS,
  worstCaseBank,
  worstCaseWithHistory,
} from '../data/transaction-worst-case.data';
import {API_URL, expect, APP_ORIGIN_HEADERS as headers, transactionRow} from '../fixtures';
import {fulfillJson} from './api-mocks';
import {expectTheme, storeTheme} from './layout';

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

export async function openWorstDays(
  page: Page,
  bankData: Parameters<typeof seedWorstCase>[1],
  width: number,
  theme: 'light' | 'dark',
) {
  await storeTheme(page, theme);
  await seedWorstCase(page, bankData, worstCaseWithHistory());
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width, height: 900});
  await page.goto(WORST_DAYS);
  await expectTheme(page, theme);
  await expect(transactionRow(page, CAFE).root).toBeVisible();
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

export const categoryWhole = (line: Locator, category: string) =>
  line.evaluate((element, text) => {
    const words = document.createTreeWalker(element, NodeFilter.SHOW_TEXT).nextNode()!;
    if (!words.textContent!.startsWith(text)) return false;
    const range = document.createRange();
    range.setStart(words, 0);
    range.setEnd(words, text.length);
    const cut = element.closest('.truncate')!.getBoundingClientRect();
    return range.getBoundingClientRect().right <= cut.right + 0.5;
  }, category);
