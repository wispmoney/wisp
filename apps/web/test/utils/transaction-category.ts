import type {Page} from '@playwright/test';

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
    if (response.request().method() === 'PATCH' && match && response.ok())
      writes.push({
        id: match[1],
        ...(response.request().postDataJSON() as Omit<CategoryWrite, 'id'>),
      });
  });
  return writes;
}
