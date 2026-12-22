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

/** Sonner: pauses its timers while `document.hidden`, read when a toast mounts and on `visibilitychange`. */
export function setToastsPaused(page: Page, paused: boolean) {
  return page.evaluate((hidden) => {
    if (hidden) Object.defineProperty(document, 'hidden', {value: true, configurable: true});
    else Reflect.deleteProperty(document, 'hidden');
    if (document.querySelector('[data-sonner-toast]'))
      document.dispatchEvent(new Event('visibilitychange'));
  }, paused);
}
