import type {Locator, Page} from '@playwright/test';

import {expect, sidebar} from '../fixtures';
import {holdRequests} from './api-mocks';
import {cellStarts, expectLoaded, layoutShifts} from './layout';
import {SAVED_DATA_KEY} from './saved-data';

export async function expectHomeOpensInPlace(page: Page) {
  const release = await holdRequests(page, '**/bank-transactions?**');
  try {
    await sidebar(page).link('Home').click();
    const grey = page.locator('[data-opener-part="latest"] [data-bone-row] > div').first();
    await expect(grey).toBeVisible();
    const waiting = await cellStarts(grey);
    release();
    const row = page.locator('[data-transaction-row]').first();
    await expect(row).toBeVisible();
    await expectLoaded(page.getByRole('main'));
    expect(layoutShifts(waiting, await cellStarts(row))).toEqual([]);
  } finally {
    release();
  }
}

export async function expectGreyRowsInPlace(page: Page, grey: Locator, cells: number) {
  const main = page.getByRole('main');
  const row = page.locator('[data-transaction-row]').first();
  await expect(row).toBeVisible();
  await expectLoaded(main);
  const loaded = await cellStarts(row);
  expect(loaded).toHaveLength(cells);
  await page.evaluate((key) => localStorage.removeItem(key), SAVED_DATA_KEY);
  const held = [
    await holdRequests(page, '**/bank-transactions?**'),
    await holdRequests(page, '**/bank-connections'),
  ];
  try {
    await page.reload();
    const line = grey.locator('[data-bone-row] > div').first();
    await expect(line).toBeVisible();
    expect(layoutShifts(loaded, await cellStarts(line))).toEqual([]);
  } finally {
    for (const release of held) release();
  }
  await expect(row).toBeVisible();
  await expectLoaded(main);
  expect(layoutShifts(loaded, await cellStarts(row))).toEqual([]);
}
