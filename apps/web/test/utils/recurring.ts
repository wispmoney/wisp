import type {Locator, Page} from '@playwright/test';

import {expect} from '../fixtures';

export const row = (scope: Page | Locator, series: string | {name: string}) =>
  typeof series === 'string'
    ? scope.getByTestId(`recurring-series-${series}`)
    : scope.getByTestId(/^recurring-series-/).filter({hasText: series.name});
/** A titled list on the page: Late, a day, Paid in <Month>, next month, a category, Income, Ended or Hidden. */
export const section = (page: Page, name: string) => page.getByRole('region', {name, exact: true});
/** The headline: "Left to pay in <Month>" in This month, "Monthly bills cost about" in All. */
export const figureOf = (page: Page) => page.getByTestId('recurring-figure');
export const detail = (page: Page) => page.getByRole('region', {name: 'Recurring payment details'});

export async function showView(page: Page, view: 'This month' | 'All') {
  await page.getByRole('radio', {name: view, exact: true}).click();
  await expect(page.getByRole('radio', {name: view, exact: true})).toBeChecked();
}

export async function closeDetails(page: Page) {
  await page.getByRole('button', {name: 'Close details'}).click();
  await expect(detail(page)).toBeHidden();
  await expect(page).not.toHaveURL(/[?&]series=/);
}
