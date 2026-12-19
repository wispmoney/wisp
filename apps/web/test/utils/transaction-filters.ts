import {type Page, expect} from '@playwright/test';

export async function openTransactionFilter(page: Page, label: string, title = label) {
  const panel = page.getByTestId('bank-transaction-filters');
  // Radix: keeps a closed panel on screen, marked `data-state="closed"`, until its fade ends.
  if (!(await panel.and(page.locator('[data-state="open"]')).isVisible()))
    await page.getByTestId('bank-transaction-filters-trigger').click();
  const back = panel.getByRole('button', {name: 'Back to filters'});
  if (await back.isVisible()) await back.click();
  const row = panel.getByRole('button', {name: new RegExp(`^${label}`)});
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
  await panel.getByRole('heading', {name: title, exact: true, level: 2}).waitFor();
  return panel;
}

export async function closeTransactionFilters(page: Page) {
  const panel = page.getByTestId('bank-transaction-filters');
  const show = panel.getByRole('button', {name: /^Show (\d+ )?transactions?$/});
  if (await show.isVisible()) await show.click();
  else await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
}

export const uncategorizedChip = (page: Page) =>
  page.getByRole('button', {name: /^[\d,]+ uncategorized$/});

export async function showUncategorized(page: Page) {
  await uncategorizedChip(page).click();
}

export const filterChip = (page: Page, value: string) =>
  page.getByRole('button', {name: `Remove filter: ${value}`, exact: true});

export const transactionsUncategorized = (page: Page, count: number) =>
  page.getByRole('link', {name: `Transactions, ${count} uncategorized`, exact: true}).first();
