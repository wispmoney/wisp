import type {Locator, Page} from '@playwright/test';

import {AI_ALLOWANCE, createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {mockBankConnections, mockBankRefresh, mockEmptyHome} from '../../utils/api-mocks';
import {effectiveOpacity, expectSubPageHeader} from '../../utils/layout';

// The service worker would serve route code from its cache, past the delays below.
test.use({storageState: {cookies: [], origins: []}, serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await page.route('**/accounts/me', (route) =>
    route.fulfill({
      json: createAccount({
        id: '00000000-0000-4000-8000-000000000001',
        name: 'Alex Example',
        email: 'alex@example.com',
      }),
    }),
  );
  await page.route('**/accounts/me/ai-allowance', (route) => route.fulfill({json: AI_ALLOWANCE}));
  await page.route('**/auth/sessions', (route) => route.fulfill({json: []}));
  await page.route('**/personal-access-tokens', (route) => route.fulfill({json: []}));
  await page.route('**/data-exports/latest', (route) => route.fulfill({json: {export: null}}));
});

const DOCUMENT_LINKS = ['Help', 'Privacy notice', 'Terms'].map(
  (label) => `${label} (opens in a new tab)`,
);

const SECTIONS = [
  {path: 'profile', label: 'Profile', shows: (page: Page) => page.getByTestId('edit-name-button')},
  {
    path: 'security',
    label: 'Security',
    shows: (page: Page) => page.getByTestId('change-password-button'),
  },
  {
    path: 'data',
    label: 'Your data',
    shows: (page: Page) => page.getByTestId('delete-account-button'),
  },
  {
    path: 'appearance',
    label: 'Appearance',
    shows: (page: Page) => page.getByRole('radio', {name: 'Dark'}),
  },
  {
    path: 'notifications',
    label: 'Notifications',
    shows: (page: Page) => page.getByRole('region', {name: 'This device', exact: true}),
  },
  {
    path: 'categories',
    label: 'Categories',
    shows: (page: Page) => page.getByRole('region', {name: 'All categories'}),
  },
  {
    path: 'tags',
    label: 'Tags',
    shows: (page: Page) => page.getByRole('region', {name: 'Your tags'}),
  },
  {
    path: 'integrations',
    label: 'Integrations',
    shows: (page: Page) => page.getByRole('heading', {name: 'Access tokens', exact: true}),
  },
] as const;

async function delayRouteCode(page: Page) {
  await page.route(/\/assets\/.+\.js$/, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, 750));
    await route.continue();
  });
}

function currentLabels(nav: Locator) {
  return nav
    .locator('a[aria-current="page"]')
    .evaluateAll((links) => links.map((link) => link.textContent?.trim()));
}

async function expectGroups(nav: Locator) {
  expect(
    await nav.getByRole('list').evaluateAll((lists) => lists.map((list) => list.ariaLabel)),
  ).toEqual(['Account', 'App', 'About Wisp']);
  for (const label of ['Account', 'App'])
    await expect(nav.getByText(label, {exact: true})).toBeVisible();
  await expect(nav.getByRole('list', {name: 'Account'}).getByRole('listitem')).toHaveText([
    /^Profile/,
    /^Security/,
    /^Your data/,
    /^Billing\s*Coming soon$/,
  ]);
  const documents = nav.getByRole('list', {name: 'About Wisp'}).getByRole('link');
  await expect(documents).toHaveText(DOCUMENT_LINKS);
  expect(
    await documents.evaluateAll((links) =>
      links.map((link) => [link.getAttribute('href'), link.getAttribute('target')]),
    ),
  ).toEqual([
    ['/help', '_blank'],
    ['/privacy', '_blank'],
    ['/terms', '_blank'],
  ]);
  await expect(nav.getByRole('button').last()).toHaveText('Log out');
  await expect(nav.getByRole('link', {name: /Billing/})).toHaveCount(0);
  await expect(nav.getByText('Coming soon', {exact: true})).toHaveCount(1);
  expect(await effectiveOpacity(nav.getByText('Coming soon', {exact: true}))).toBe(1);
  expect(await effectiveOpacity(nav.getByText('Billing', {exact: true}))).toBeLessThan(1);
}

test.describe('Settings navigation', () => {
  test('on desktop, Settings opens Profile, every section is at its address and in its group in the list', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/settings');
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await expect(page.getByRole('heading', {level: 1})).toHaveText('Settings');

    const nav = page.getByRole('navigation', {name: 'Settings sections'});
    await expect(nav.getByRole('link')).toHaveText([
      ...SECTIONS.map((section) => section.label),
      ...DOCUMENT_LINKS,
    ]);
    await expectGroups(nav);

    for (const section of SECTIONS) {
      await page.goto(`/settings/${section.path}`);
      await expect.poll(() => currentLabels(nav)).toEqual([section.label]);
      await expect(
        page.getByRole('heading', {level: 2, name: section.label, exact: true}),
      ).toBeVisible();
      await expect(section.shows(page)).toBeVisible();
    }

    for (const section of [...SECTIONS].reverse()) {
      await nav.getByRole('link', {name: section.label, exact: true}).click();
      await expect(page).toHaveURL(new RegExp(`/settings/${section.path}$`));
      await expect(section.shows(page)).toBeVisible();
      expect(await currentLabels(nav)).toEqual([section.label]);
    }

    await page.goto('/settings/account');
    await expect(page).toHaveURL(/\/settings\/profile$/);
  });

  test('on a phone, Settings opens over the page its gear is on and goes back to it', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/accounts');
    const header = page.getByTestId('app-phone-header');
    await header.getByRole('link', {name: 'Settings', exact: true}).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expectSubPageHeader(page, 'Settings');
    const backToList = header.getByRole('link', {name: 'Back to Settings'});
    const list = page.getByRole('navigation', {name: 'Settings sections'});
    await expect(list.getByRole('link')).toHaveText([
      ...SECTIONS.map((section) => section.label),
      ...DOCUMENT_LINKS,
    ]);
    await expectGroups(list);
    for (const link of await list.getByRole('link').all())
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // The document links are one row of buttons across the list's whole width.
    const sectionsBox = (await list.getByRole('list', {name: 'Account'}).boundingBox())!;
    const documentBoxes = await Promise.all(
      (await list.getByRole('list', {name: 'About Wisp'}).getByRole('link').all()).map(
        async (link) => (await link.boundingBox())!,
      ),
    );
    expect(new Set(documentBoxes.map((box) => Math.round(box.y))).size).toBe(1);
    expect(documentBoxes[0].x).toBeCloseTo(sectionsBox.x, 0);
    expect(documentBoxes[2].x + documentBoxes[2].width).toBeCloseTo(
      sectionsBox.x + sectionsBox.width,
      0,
    );

    for (const section of SECTIONS) {
      await list.getByRole('link', {name: new RegExp(`^${section.label}`)}).click();
      await expect(page).toHaveURL(new RegExp(`/settings/${section.path}$`));
      await expectSubPageHeader(page, section.label);
      await expect(section.shows(page)).toBeVisible();
      await backToList.click();
      await expect(page).toHaveURL(/\/settings$/);
      await expect(list).toBeVisible();
    }
    await header.getByRole('button', {name: 'Back', exact: true}).click();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(header.getByRole('link', {name: 'Wisp home'})).toBeVisible();

    await page.goto('/settings/integrations');
    await expectSubPageHeader(page, 'Integrations');
    await expect(page.getByRole('navigation', {name: 'Settings sections'})).toHaveCount(0);
    await backToList.click();
    await expect(page).toHaveURL(/\/settings$/);
    await header.getByRole('button', {name: 'Back', exact: true}).click();
    await expect(page).toHaveURL(/\/$/);
  });

  test('only the section being opened is current while its code loads', async ({page}) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/settings/security');
    const nav = page.getByRole('navigation', {name: 'Settings sections'});
    await expect(page.getByTestId('change-password-button')).toBeVisible();

    await delayRouteCode(page);
    await nav.getByRole('link', {name: 'Integrations'}).click();
    await expect(page).toHaveURL(/\/settings\/integrations$/);
    expect(await currentLabels(nav)).toEqual(['Integrations']);
    await expect(page.getByRole('heading', {name: 'Access tokens', exact: true})).toBeVisible();
    expect(await currentLabels(nav)).toEqual(['Integrations']);
  });

  test('moves the phone tab bar marker as soon as another page opens', async ({page}) => {
    await mockEmptyHome(page);
    await mockBankRefresh(page);
    await mockBankConnections(page, []);
    await page.setViewportSize({width: 320, height: 700});
    await page.goto('/settings/security');
    const tabBar = page.getByTestId('app-tab-bar');
    // Settings opens from the header, so no tab marks it.
    await expect(tabBar.locator('a[aria-current="page"]')).toHaveCount(0);

    await delayRouteCode(page);
    await tabBar.getByRole('link', {name: 'Home'}).click();
    await expect(page).toHaveURL(/^https?:\/\/[^/]+\/(?:\?|$)/);
    expect(await currentLabels(tabBar)).toEqual(['Home']);
  });
});
