import type {Page} from '@playwright/test';

import {expect} from '../fixtures';

export async function pickTransactionCategory(page: Page, name: string) {
  await page.getByRole('combobox', {name: 'Transaction category'}).click();
  if (page.viewportSize()!.width >= 1024) {
    await page.getByRole('option', {name, exact: true}).click();
    return;
  }
  const sheet = page.getByTestId('category-sheet');
  await expect(sheet.getByRole('heading', {name: 'Transaction category'})).toBeVisible();
  await sheet.getByRole('button', {name, exact: true}).click();
  await expect(sheet).toBeHidden();
}
