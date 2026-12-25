import {expect, test} from '../../fixtures';
import {atLargeText, boxOf} from '../../utils/layout';

test.use({storageState: {cookies: [], origins: []}, viewport: {width: 390, height: 844}});

const TOO_OLD = 'This browser is too old for Wisp';

test('a browser below the supported minimum shows which browsers Wisp works in instead of the app', async ({
  page,
}) => {
  await page.addInitScript(() => {
    CSS.supports = () => false;
    // Browsers: Internet Explorer 11 has no document.currentScript.
    Object.defineProperty(document, 'currentScript', {value: undefined});
  });
  await page.goto('/login');

  await expect(page.getByRole('heading', {level: 1, name: TOO_OLD})).toBeVisible();
  await expect(
    page.getByText(
      'Supported browsers are Chrome and Edge 111 or later, Firefox 128 or later, Safari 16.4 or later, and Samsung Internet 22 or later.',
    ),
  ).toBeVisible();
  const symbol = page.locator('img').filter({visible: true});
  await expect
    .poll(() => symbol.evaluate((image: HTMLImageElement) => image.naturalWidth))
    .toBeGreaterThan(0);
  const last = page.getByText('Update this browser, or switch to one of these.');
  const [top, bottom] = await Promise.all([symbol, last].map(boxOf));
  expect(Math.abs((top.y + bottom.y + bottom.height) / 2 - 422)).toBeLessThan(2);
  await expect(last).toHaveCSS('font-size', '16px');
  await atLargeText(page, async () => {
    await expect(last).toHaveCSS('font-size', '24px');
    await expect(symbol).toHaveCSS('width', '64px');
  });
  await expect(page.getByRole('textbox')).toHaveCount(0);
  await expect(page.locator('link[rel="stylesheet"]')).toHaveCount(0);
});

test('a supported browser opens the app without the old-browser message', async ({page}) => {
  await page.goto('/login');

  await expect(page.getByRole('textbox').first()).toBeVisible();
  await expect(page.getByText(TOO_OLD)).toHaveCount(0);
});
