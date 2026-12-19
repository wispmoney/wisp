import {type Page, expect} from '@playwright/test';

const escaped = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

const MORE = ['Category source', 'Sort by'];

export const filtersLayer = (page: Page) => page.locator('[data-layer]');

export async function openFilters(page: Page) {
  const layer = filtersLayer(page);
  if (!(await layer.isVisible()))
    await page
      .getByTestId('transactions-toolbar')
      .getByRole('button', {name: /^Filters/})
      .click();
  await expect(layer).toBeVisible();
  return layer;
}

export async function openTransactionFilter(page: Page, facet: string) {
  const layer = await openFilters(page);
  const back = layer.getByRole('button', {name: 'Back', exact: true});
  if (await back.isVisible()) await back.click();
  if (MORE.includes(facet)) {
    const more = layer.getByRole('button', {name: 'More filters and sorting'});
    if (await more.isVisible()) await more.click();
  }
  await layer
    .locator('[data-facet]')
    .filter({has: page.getByText(facet, {exact: true})})
    .click();
  await expect(layer.getByRole('heading', {name: facet, exact: true, level: 2})).toBeVisible();
  return layer;
}

export async function closeTransactionFilters(page: Page) {
  const layer = filtersLayer(page);
  await layer.getByRole('button', {name: /^Show (\d+ )?transactions?$/}).click();
  await expect(layer).toBeHidden();
}

export const uncategorizedChip = (page: Page) =>
  page.getByRole('button', {name: /^[\d,]+ uncategorized$/});

export async function showUncategorized(page: Page) {
  await uncategorizedChip(page).click();
}

export const filterChip = (page: Page, value: string) =>
  page
    .getByTestId('bank-transaction-filter-chips')
    .getByRole('button', {name: new RegExp(`^Remove [a-z ]+, ${escaped(value)}$`)});

export const transactionsUncategorized = (page: Page, count: number) =>
  page.getByRole('link', {name: `Transactions, ${count} uncategorized`, exact: true}).first();
