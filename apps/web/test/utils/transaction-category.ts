import type {Locator, Page} from '@playwright/test';
import type {
  BankTransactionBulkCategoryUpdate,
  BankTransactionCategory,
  BankTransactionCategoryFollowUp,
  BankTransactionCategoryUpdate,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, expect} from '../fixtures';

type CategoryWrite = {id: string; category: string; followUps?: BankTransactionCategoryFollowUp[]};

export function recordSavedCategoryWrites(page: Page) {
  const writes: CategoryWrite[] = [];
  page.on('response', (response) => {
    const match = new URL(response.url()).pathname.match(
      /\/bank-transactions\/([\da-f-]{36})\/category$/,
    );
    if (response.request().method() !== 'PATCH' || !match || !response.ok()) return;
    const {category, followUps} = response
      .request()
      .postDataJSON() as BankTransactionCategoryUpdate;
    writes.push({id: match[1], category, followUps});
  });
  return writes;
}

export async function categorizeElsewhere(
  page: Page,
  id: string,
  category: BankTransactionCategory,
) {
  const response = await page.request.patch(`${API_URL}/bank-transactions/${id}/category`, {
    data: {category} satisfies BankTransactionCategoryUpdate,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(response.ok()).toBe(true);
}

export async function pressUntil(button: Locator, arrived: Locator) {
  await expect(async () => {
    if (!(await arrived.isVisible())) await button.click({timeout: 1000});
    await expect(arrived).toBeVisible({timeout: 200});
  }).toPass();
}

export function recordFilings(page: Page) {
  const filings: {ids: string[]; category: string}[] = [];
  page.on('response', (response) => {
    if (!response.url().endsWith('/bank-transactions/bulk-category') || !response.ok()) return;
    const {transactionIds = [], category} = response
      .request()
      .postDataJSON() as BankTransactionBulkCategoryUpdate;
    filings.push({ids: [...transactionIds].sort(), category});
  });
  return filings;
}
