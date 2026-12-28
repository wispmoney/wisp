import type {Page} from '@playwright/test';

// Chromium: the headless shell refuses clipboard writes without the permission.
export async function recordCopies(page: Page) {
  if (page.context().browser()?.browserType().name() === 'chromium')
    await page.context().grantPermissions(['clipboard-write']);
  await page.addInitScript(() => {
    const copies: string[] = [];
    Object.assign(window, {__copies: copies});
    const writeText = Object.getOwnPropertyDescriptor(Clipboard.prototype, 'writeText')!.value as (
      this: Clipboard,
      text: string,
    ) => Promise<void>;
    Clipboard.prototype.writeText = function (this: Clipboard, text: string) {
      copies.push(text);
      return writeText.call(this, text);
    };
  });
  return () => page.evaluate(() => (window as unknown as {__copies: string[]}).__copies);
}

export const refuseCopies = (page: Page) =>
  page.addInitScript(() => {
    Clipboard.prototype.writeText = () => Promise.reject(new DOMException('', 'NotAllowedError'));
  });
