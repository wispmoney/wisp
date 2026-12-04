import type {Page} from '@playwright/test';

import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';

test.use({storageState: {cookies: [], origins: []}, viewport: {width: 390, height: 844}});

const TOO_OLD = 'This browser is too old for Wisp';

function mockLoggedOut(page: Page) {
  return page.route('**/accounts/me', (route) =>
    ['fetch', 'xhr'].includes(route.request().resourceType())
      ? fulfillJson(route, {message: 'Unauthorized'}, 401)
      : route.continue(),
  );
}

test('a browser below the supported minimum shows which browsers Wisp works in instead of the app', async ({
  page,
}) => {
  await mockLoggedOut(page);
  await page.addInitScript(() => {
    CSS.supports = () => false;
  });
  await page.goto('/login');

  await expect(page.getByRole('heading', {level: 1, name: TOO_OLD})).toBeVisible();
  await expect(
    page.getByText(
      'Wisp works in Chrome and Edge 111 or later, Firefox 128 or later, Safari 16.4 or later, and Samsung Internet 22 or later.',
    ),
  ).toBeVisible();
  await expect(page.getByRole('textbox')).toHaveCount(0);
  expect(await page.locator('link[rel="stylesheet"]').count()).toBe(0);
});

test('a supported browser opens the app without the old-browser message', async ({page}) => {
  await mockLoggedOut(page);
  await page.goto('/login');

  await expect(page.getByRole('textbox').first()).toBeVisible();
  await expect(page.getByText(TOO_OLD)).toHaveCount(0);
});
