import {type Page, expect} from '@playwright/test';

/** Opens the menu and one of its rows: `label` starts the row's name, `title` is its panel's when they differ. */
export async function openTransactionFilter(page: Page, label: string, title = label) {
  const panel = page.getByTestId('bank-transaction-filters');
  // Radix keeps a closed panel on screen, marked `data-state="closed"`, until its fade ends.
  if (!(await panel.and(page.locator('[data-state="open"]')).isVisible()))
    await page.getByTestId('bank-transaction-filters-trigger').click();
  const back = panel.getByRole('button', {name: 'Back to filters'});
  if (await back.isVisible()) await back.click();
  const row = panel.getByRole('button', {name: new RegExp(`^${label}`)});
  // On a desktop the list stays beside its open panel, and pressing that panel's row again would close it.
  if ((await row.getAttribute('aria-expanded')) !== 'true') await row.click();
  await panel.getByRole('heading', {name: title, exact: true, level: 2}).waitFor();
  return panel;
}

/** Closes the menu: with the phone sheet's one button where it shows, with Escape otherwise. */
export async function closeTransactionFilters(page: Page) {
  const panel = page.getByTestId('bank-transaction-filters');
  const show = panel.getByRole('button', {name: /^Show (\d+ )?transactions?$/});
  if (await show.isVisible()) await show.click();
  else await page.keyboard.press('Escape');
  await expect(panel).toBeHidden();
}

/** Sets a Status value from the menu, or drops the one in force, then closes the menu. */
export async function toggleTransactionStatus(page: Page, status: 'To check' | 'Waiting') {
  const panel = await openTransactionFilter(page, 'Status');
  await panel.getByRole('option', {name: status, exact: true}).click();
  await closeTransactionFilters(page);
}

/** The × of the chip for a filter in force, named by every value it holds. */
export const filterChip = (page: Page, value: string) =>
  page.getByRole('button', {name: `Remove filter: ${value}`, exact: true});

/** The Transactions link of the navigation, which carries how many transactions are to check. */
export const transactionsToCheck = (page: Page, count: number) =>
  page.getByRole('link', {name: `Transactions, ${count} to check`, exact: true}).first();
