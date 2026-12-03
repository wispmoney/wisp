import type {Page} from '@playwright/test';

import {expect} from '../fixtures';

/**
 * Picks a category in the open transaction's details: from the list under the select beside the list from 1024px,
 * from a sheet over the details below that.
 */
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
