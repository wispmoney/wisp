import type {Page} from '@playwright/test';

export async function openTransactionFilter(page: Page, label: string) {
  const panel = page.getByTestId('bank-transaction-filters');
  // Radix keeps a closed panel on screen, marked `data-state="closed"`, until its fade ends.
  if (!(await panel.and(page.locator('[data-state="open"]')).isVisible()))
    await page.getByTestId('bank-transaction-filters-trigger').click();
  const back = panel.getByRole('button', {name: 'Back to filters'});
  if (await back.isVisible()) await back.click();
  await panel.getByRole('button', {name: new RegExp(`^${label}`)}).click();
  await panel.getByRole('heading', {name: label, exact: true}).waitFor();
  return panel;
}
