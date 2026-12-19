import {Locator, Page} from '@playwright/test';

export const toasts = (page: Page) => page.locator('[data-sonner-toast]');

/**
 * Sonner: renders a toast in a timeout after it is raised. Playwright: a retrying `toHaveCount` would wait an extra
 * toast out.
 */
export async function countAfterToasts(page: Page, locator: Locator) {
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
  return locator.count();
}
