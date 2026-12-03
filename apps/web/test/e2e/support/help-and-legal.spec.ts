import type {Page} from '@playwright/test';
import type {SupportBanner} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {expectBankConnectionLine} from '../../utils/bank-connections';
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

      test('Help, the privacy notice and Terms open logged out, linked to each other, each with its contents', async ({
        page,
      }) => {
        await mockLoggedOut(page);
        await page.goto('/help');
        await expect(page.locator('html')).toContainClass(colorScheme);
        await expect(page).toHaveTitle('Help · Wisp');
        const main = page.getByRole('main');
        await expect(main.getByRole('heading', {level: 1})).toHaveText('Help');
        await expect(main).toContainText('Wisp replies within 3 working days.');
        await expect(
          main.getByRole('link', {name: 'support@wispmoney.com'}).first(),
        ).toHaveAttribute('href', 'mailto:support@wispmoney.com');
        await expect(main).toContainText(
          'Wisp works in Chrome and Edge 116 or later, Firefox 128 or later, Safari 17.4 or later, and Samsung Internet 24 or later.',
        );
        await expect(main.getByRole('status')).toHaveCount(0);
        await expectNoHorizontalOverflow(page);

        await page
          .getByRole('navigation', {name: 'Wisp pages'})
          .getByRole('link', {name: 'Privacy notice'})
          .click();
        await expect(page).toHaveURL(/\/privacy$/);
        await expect(page).toHaveTitle('Privacy notice · Wisp');
        await expect(page.getByRole('heading', {level: 1})).toHaveText('Privacy notice');
        await expect(page.getByRole('main')).toContainText(
          'Wisp is a trade name registered with the Dutch Chamber of Commerce (KvK) under number 42233518. Its VAT number is NL005604665B28.',
        );
        await expect(
          page
            .getByRole('navigation', {name: 'Wisp pages'})
            .getByRole('link', {name: 'Privacy notice'}),
        ).toHaveAttribute('aria-current', 'page');
        // The contents list sits beside the text on a wide screen and folds open on a phone.
        if (width < 1024) await page.locator('summary', {hasText: 'On this page'}).click();
        await page
          .getByRole('link', {name: 'How long data stays', exact: true})
          .filter({visible: true})
          .click();
        await expect(page).toHaveURL(/\/privacy#how-long-data-stays$/);
        await expect(
          page.getByRole('heading', {level: 2, name: 'How long data stays'}),
        ).toBeInViewport();
        await expectNoHorizontalOverflow(page);

        await page.goto('/terms');
        await expect(page).toHaveTitle('Terms · Wisp');
        await expect(page.getByRole('heading', {level: 1})).toHaveText('Terms');
        await expect(page.getByRole('main')).toContainText(
          'under number 42233518. Its VAT number is NL005604665B28.',
        );
        await expect(page.getByRole('main')).toContainText('You must be 18 or older');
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
  await expect(page.getByRole('main').getByRole('status')).toHaveText(BANNER);

  await page.unroute('**/accounts/me');
  await mockApi(page, '**/accounts/me', createAccount());
  await page.goto('/settings/profile');
  await expect(page.getByTestId('support-banner')).toHaveText(BANNER);
  await expect(page.getByRole('link', {name: 'Help (opens in a new tab)'})).toHaveAttribute(
    'href',
    '/help',
  );
  await page.goto('/help');
  await expect(page.getByRole('main').getByRole('status')).toHaveText(BANNER);
});

test('the official-addresses link in every email opens that section of Help', async ({page}) => {
  await mockLoggedOut(page);
  await page.goto('/help#official-addresses');
  const heading = page.getByRole('heading', {name: 'Is this email or link really from Wisp?'});
  await expect(heading).toBeInViewport();
  const official = page.locator('section', {has: heading});
  for (const [name, href] of [
    ['wispmoney.com', 'https://wispmoney.com'],
    ['app.wispmoney.com', 'https://app.wispmoney.com'],
    ['no-reply@wispmoney.com', 'mailto:no-reply@wispmoney.com'],
    ['support@wispmoney.com', 'mailto:support@wispmoney.com'],
  ])
    await expect(official.getByRole('link', {name, exact: true})).toHaveAttribute('href', href);
  await expect(official).toContainText(
    "Wisp never asks for your bank password. You log in to your bank only on your bank's own site.",
  );
  await expectBankConnectionLine(official);
});

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 900}, hasTouch: true, isMobile: true});

  test('the Settings list shows the banner above its sections', async ({page}) => {
    await mockApi(page, '**/accounts/me', createAccount());
    await mockBanner(page, BANNER);
    await page.goto('/settings');
    const sections = page.getByRole('navigation', {name: 'Settings sections'});
    const banner = page.getByTestId('support-banner');
    await expect(banner).toHaveText(BANNER);
    const bannerBox = (await banner.boundingBox())!;
    const firstGroup = (await sections.getByRole('list', {name: 'Account'}).boundingBox())!;
    expect(bannerBox.y + bannerBox.height).toBeLessThanOrEqual(firstGroup.y);
    await expectNoHorizontalOverflow(page);
  });
});
