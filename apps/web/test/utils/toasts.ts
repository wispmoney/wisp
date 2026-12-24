import {Locator, Page} from '@playwright/test';

export const toasts = (page: Page) =>
  page.locator('[data-notice]:not([hidden], [data-ending-style])');

/**
 * React: may render a message after the change that raised it. Playwright: a retrying `toHaveCount` would wait an extra
 * message out.
 */
export async function countAfterToasts(page: Page, locator: Locator) {
  await page.evaluate(() => new Promise((resolve) => setTimeout(resolve, 0)));
  return locator.count();
}

export function setToastsPaused(page: Page, paused: boolean) {
  return page.evaluate((hidden) => {
    if (hidden) Object.defineProperty(document, 'hidden', {value: true, configurable: true});
    else Reflect.deleteProperty(document, 'hidden');
    document.dispatchEvent(new Event('visibilitychange'));
  }, paused);
}
