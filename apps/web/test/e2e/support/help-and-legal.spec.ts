import type {Page} from '@playwright/test';
import type {SupportBanner} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {expectNoHorizontalOverflow} from '../../utils/layout';

test.use({storageState: {cookies: [], origins: []}});

const BANNER = 'Imports are slow today. Your data is safe, and replies may take an extra day.';

function mockApi(page: Page, url: string, body: unknown, status = 200) {
  return page.route(url, (route) =>
    ['fetch', 'xhr'].includes(route.request().resourceType())
      ? fulfillJson(route, body, status)
      : route.continue(),
  );
}

function mockLoggedOut(page: Page) {
  return mockApi(page, '**/accounts/me', {message: 'Unauthorized'}, 401);
}

function mockBanner(page: Page, text: string | null) {
  return mockApi(page, '**/support-banner', {text} satisfies SupportBanner);
}

for (const width of [1280, 390]) {
  for (const colorScheme of ['light', 'dark'] as const) {
    test.describe(`at ${width}px in ${colorScheme}`, () => {
      test.use({viewport: {width, height: 900}, colorScheme});

      test('Help, the privacy notice and Terms open logged out, linked to each other', async ({
        page,
      }) => {
        await mockLoggedOut(page);
        await page.goto('/help');
        await expect(page.locator('html')).toContainClass(colorScheme);
        await expect(page).toHaveTitle('Help · Wisp');
        const help = page.getByTestId('auth-page');
        await expect(help.getByRole('heading', {level: 1})).toHaveText('Help');
        await expect(help).toContainText('We reply within 3 working days.');
        await expect(help.getByRole('link', {name: 'support@wispmoney.com'})).toHaveAttribute(
          'href',
          'mailto:support@wispmoney.com',
        );
        await expect(help).toContainText(
          'Wisp supports the last two versions of Chrome, Safari, Firefox and Edge.',
        );
        await expect(help.getByRole('status')).toHaveCount(0);
        await expectNoHorizontalOverflow(page);

        await help.getByRole('link', {name: 'Privacy notice'}).click();
        await expect(page).toHaveURL(/\/privacy$/);
        await expect(page).toHaveTitle('Privacy notice · Wisp');
        await expect(page.getByRole('heading', {level: 1})).toHaveText('Privacy notice');
        await expect(
          page.getByRole('heading', {name: 'What goes to the AI provider'}),
        ).toBeVisible();
        await expectNoHorizontalOverflow(page);

        await page.goto('/terms');
        await expect(page).toHaveTitle('Terms · Wisp');
        await expect(page.getByRole('heading', {level: 1})).toHaveText('Terms');
        await expect(page.getByTestId('auth-page')).toContainText('You must be 18 or older');
        await expectNoHorizontalOverflow(page);
      });
    });
  }
}

test('a support banner the operator set shows on Help and atop the Settings sections', async ({
  page,
}) => {
  await mockLoggedOut(page);
  await mockBanner(page, BANNER);
  await page.goto('/help');
  await expect(page.getByTestId('auth-page').getByRole('status')).toHaveText(BANNER);

  await page.unroute('**/accounts/me');
  await mockApi(page, '**/accounts/me', createAccount());
  await page.goto('/settings/profile');
  await expect(page.getByTestId('support-banner')).toHaveText(BANNER);
  await page.getByRole('link', {name: 'Help and support'}).click();
  await expect(page).toHaveURL(/\/help$/);
  await expect(page.getByRole('status')).toHaveText(BANNER);
});

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 900}, hasTouch: true, isMobile: true});

  test('the Settings list shows the banner first and ends with Help and support', async ({
    page,
  }) => {
    await mockApi(page, '**/accounts/me', createAccount());
    await mockBanner(page, BANNER);
    await page.goto('/settings');
    const sections = page.getByRole('navigation', {name: 'Settings sections'});
    const banner = page.getByTestId('support-banner');
    await expect(banner).toHaveText(BANNER);
    const bannerBox = (await banner.boundingBox())!;
    const firstGroup = (await sections.getByRole('list', {name: 'Account'}).boundingBox())!;
    expect(bannerBox.y + bannerBox.height).toBeLessThanOrEqual(firstGroup.y);
    await expect(sections.getByRole('link', {name: 'Help and support'})).toHaveAttribute(
      'href',
      '/help',
    );
    await expectNoHorizontalOverflow(page);
  });
});
