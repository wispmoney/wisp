import type {Locator, Page} from '@playwright/test';

import {expect} from '../fixtures';

export const row = (scope: Page | Locator, series: string | {name: string}) =>
  typeof series === 'string'
    ? scope.getByTestId(`recurring-series-${series}`)
    : scope.getByTestId(/^recurring-series-/).filter({hasText: series.name});
export const group = (page: Page, name: 'Late' | 'Coming up' | 'Paid' | 'Income') =>
  page.getByRole('region', {name, exact: true});
export const card = (page: Page, name: 'Bills' | 'Income') =>
  page.getByRole('region', {name, exact: true});
export const summaryOf = (page: Page) => page.getByTestId('recurring-summary');
export const detail = (page: Page) => page.getByRole('region', {name: 'Recurring payment details'});

export async function closeDetails(page: Page) {
  await page.getByRole('button', {name: 'Close details'}).click();
  await expect(detail(page)).toBeHidden();
  await expect(page).not.toHaveURL(/[?&]series=/);
}
