import type {Locator, Page, Request} from '@playwright/test';

import {expect} from '../fixtures';

export const transactionDetails = (page: Page) =>
  page.locator('[data-layer]:has([data-testid="transaction-details"])');

export const transactionRow = (page: Page, id: string) =>
  page.getByTestId(`bank-transaction-row-${id}`).getByRole('button').first();

export function recordWrites(page: Page) {
  const writes: string[] = [];
  const record = (request: Request) => {
    if (request.method() !== 'GET' && request.url().includes('/bank-transactions'))
      writes.push(`${request.method()} ${new URL(request.url()).pathname}`);
  };
  page.on('request', record);
  return writes;
}

export async function chooseCategory(details: Locator, name: string) {
  await details.getByRole('button', {name: /^Category/}).click();
  await expect(details.getByRole('heading', {name: 'Category'})).toBeVisible();
  await details.getByRole('option', {name, exact: true}).click();
  await expect(details.getByRole('heading', {name: 'Review changes'})).toBeVisible();
}

export async function tabTo(page: Page, target: Locator, limit = 30) {
  for (let step = 0; step < limit; step++) {
    if (await target.evaluate((element) => element === document.activeElement)) return;
    await page.keyboard.press('Tab');
  }
  await expect(target).toBeFocused();
}
