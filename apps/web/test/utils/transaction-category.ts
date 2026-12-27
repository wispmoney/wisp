import type {Locator, Page} from '@playwright/test';
import type {
  BankTransactionBulkCategoryUpdate,
  BankTransactionCategoryUpdate,
} from '@wisp/contracts';

import {expect} from '../fixtures';

export async function pickTransactionCategory(page: Page, name: string) {
  await page.getByRole('combobox', {name: 'Transaction category'}).click();
  if (page.viewportSize()!.width >= 1024) {
    await page.getByRole('option', {name, exact: true}).click();
    return;
  }
  const sheet = page.getByRole('dialog', {name: 'Transaction category'});
  await expect(sheet).toBeVisible();
  await sheet.getByRole('button', {name, exact: true}).click();
  await expect(sheet).toBeHidden();
}

type CategoryWrite = {id: string; category: string; applyToTransactionIds?: string[]};

export function recordSavedCategoryWrites(page: Page) {
  const writes: CategoryWrite[] = [];
  page.on('response', (response) => {
    const match = new URL(response.url()).pathname.match(
      /\/bank-transactions\/([\da-f-]{36})\/category$/,
    );
    if (response.request().method() !== 'PATCH' || !match || !response.ok()) return;
    const {category, applyToTransactionIds} = response
      .request()
      .postDataJSON() as BankTransactionCategoryUpdate;
    writes.push({id: match[1], category, applyToTransactionIds});
  });
  return writes;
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
