import type {Locator, Page} from '@playwright/test';

import {AI_ALLOWANCE, createAccount} from '../../data/account.data';
import {API_URL, expect, test} from '../../fixtures';
import {mockBankConnections, mockBankRefresh, mockEmptyHome} from '../../utils/api-mocks';
import {animationsSettled, boxOf, effectiveOpacity, pageScroller} from '../../utils/layout';

// The service worker would serve route code from its cache, past the delay below.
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
    shows: (page: Page) => page.getByRole('region', {name: 'Transactions per category'}),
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
  ).toEqual(['Account', 'App']);
  for (const label of ['Account', 'App'])
    await expect(nav.getByText(label, {exact: true})).toBeVisible();
  await expect(nav.getByRole('list', {name: 'Account'}).getByRole('listitem')).toHaveText([
    /^Profile/,
    /^Security/,
    /^Your data/,
    /^Billing\s*Coming soon$/,
  ]);
  await expect(nav.getByRole('button').last()).toHaveText('Log out');
  await expect(nav.getByRole('link', {name: /Billing/})).toHaveCount(0);
  await expect(nav.getByText('Coming soon', {exact: true})).toHaveCount(1);
  expect(await effectiveOpacity(nav.getByText('Coming soon', {exact: true}))).toBe(1);
  expect(await effectiveOpacity(nav.getByText('Billing', {exact: true}))).toBeLessThan(1);
}

/** How far below the header a section's first line of text sits. */
const firstLineTop = (dialog: Locator) =>
  dialog.locator('header').evaluate((header) => {
    const walker = document.createTreeWalker(header.parentElement!, NodeFilter.SHOW_TEXT);
    for (let node = walker.nextNode(); node; node = walker.nextNode()) {
      if (!node.textContent?.trim() || header.contains(node)) continue;
      if (node.parentElement!.closest('.sr-only')) continue;
      const range = document.createRange();
      range.selectNodeContents(node);
      const box = range.getBoundingClientRect();
      if (box.height) return box.top - header.getBoundingClientRect().bottom;
    }
    return Number.NaN;
  });

const settingsDialog = (page: Page) => page.getByRole('dialog', {name: 'Settings'});
const HOME = /^https?:\/\/[^/]+\/(?:\?|$)/;

async function expectClosedOver(page: Page, address: RegExp, underneath: Locator) {
  await expect(settingsDialog(page)).toBeHidden();
  await expect(page).toHaveURL(address);
  await expect(underneath).toBeVisible();
}

const enterAnimation = (dialog: Locator) =>
  dialog.evaluate((element) => getComputedStyle(element).animationName);

test.describe('Settings navigation', () => {
  test('on desktop, Settings opens over the page it is opened from, lists every section in its group, and closes back to that page', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/privacy');
    await page.goto('/help');
    const helpHeading = page.getByRole('heading', {level: 1, name: 'Help'});
    await expect(helpHeading).toBeVisible();
    const scroller = pageScroller(page);
    await scroller.evaluate((element) => (element.scrollTop = 600));
    const scrollTop = () => scroller.evaluate((element) => element.scrollTop);
    const gear = page.getByTestId('app-sidebar').getByRole('link', {name: 'Settings'});

    await gear.click();
    const dialog = settingsDialog(page);
    // Over a page already shown, Settings zooms in.
    expect(await enterAnimation(dialog)).not.toBe('none');
    await animationsSettled(dialog);
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await expect(dialog.getByRole('heading', {level: 1})).toHaveText('Settings');
    await expect(dialog.getByRole('heading', {level: 2, name: 'Profile'})).toBeVisible();
    await expect(page.getByTestId('app-sidebar').locator('a[aria-current="page"]')).toHaveText(
      'Settings',
    );
    // The page stays underneath, where it was left.
    await expect(page.locator('h1', {hasText: 'Help'})).toBeAttached();
    expect(await scrollTop()).toBe(600);

    const nav = dialog.getByRole('navigation', {name: 'Settings sections'});
    await expect(nav.getByRole('link')).toHaveText(SECTIONS.map((section) => section.label));
    await expectGroups(nav);
    // Log out sits at the foot of the section column.
    const logOutBox = await boxOf(nav.getByRole('button', {name: 'Log out'}));
    const dialogBox = await boxOf(dialog);
    expect(dialogBox.y + dialogBox.height - (logOutBox.y + logOutBox.height)).toBeLessThan(24);

    // Every section's first line sits at one height, so switching sections moves nothing.
    const firstLines: number[] = [];
    for (const section of [...SECTIONS].reverse()) {
      await nav.getByRole('link', {name: section.label, exact: true}).click();
      await expect(page).toHaveURL(new RegExp(`/settings/${section.path}$`));
      await expect(
        dialog.getByRole('heading', {level: 2, name: section.label, exact: true}),
      ).toBeVisible();
      await expect(section.shows(page)).toBeVisible();
      expect(await currentLabels(nav)).toEqual([section.label]);
      firstLines.push(await firstLineTop(dialog));
    }
    // Text of different sizes centres within half a pixel of each other.
    expect(Math.max(...firstLines) - Math.min(...firstLines)).toBeLessThan(1);

    // Switching sections replaced the address each time, so one Back closes Settings.
    await page.goBack();
    await expectClosedOver(page, /\/help$/, helpHeading);
    expect(await scrollTop()).toBe(600);
    await expect(gear).toBeFocused();

    await gear.click();
    await dialog.getByRole('button', {name: 'Close Settings'}).click();
    await expectClosedOver(page, /\/help$/, helpHeading);
    await expect(gear).toBeFocused();

    await gear.click();
    await expect(dialog).toBeVisible();
    await page.keyboard.press('Escape');
    await expectClosedOver(page, /\/help$/, helpHeading);

    await gear.click();
    await expect(dialog).toBeVisible();
    await page.mouse.click(10, 450);
    await expectClosedOver(page, /\/help$/, helpHeading);
    expect(await scrollTop()).toBe(600);

    // A link to a section from a page of the app opens it over that page.
    await page.getByRole('link', {name: 'Open Security'}).first().click();
    await expect(page).toHaveURL(/\/settings\/security$/);
    await expect(dialog.getByRole('heading', {level: 2, name: 'Security'})).toBeVisible();
    await page.keyboard.press('Escape');
    await expectClosedOver(page, /\/help$/, helpHeading);

    // Closing took Settings out of the history, so Back leaves Help.
    await page.goBack();
    await expect(page).toHaveURL(/\/privacy$/);
  });

  test('a Settings address opened afresh, or from the privacy notice, opens Settings over Home', async ({
    page,
  }) => {
    await mockEmptyHome(page);
    await mockBankRefresh(page);
    await mockBankConnections(page, []);
    await page.setViewportSize({width: 1440, height: 900});
    const home = page.getByTestId('app-sidebar').getByRole('link', {name: 'Home', exact: true});

    await page.goto('/settings');
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await expect(page.getByTestId('edit-name-button')).toBeVisible();
    await page.goto('/settings/account');
    await expect(page).toHaveURL(/\/settings\/profile$/);

    await page.goto('/settings/security');
    const dialog = settingsDialog(page);
    await expect(dialog.getByRole('heading', {level: 2, name: 'Security'})).toBeVisible();
    // Loaded as the page, Settings is there at once.
    expect(await enterAnimation(dialog)).toBe('none');
    await expect(page.getByTestId('change-password-button')).toBeVisible();
    await dialog.getByRole('button', {name: 'Close Settings'}).click();
    await expectClosedOver(page, HOME, home);
    await expect(home).toHaveAttribute('aria-current', 'page');

    await page.goto('/privacy');
    await page.locator('main a[href="/settings/data"]').first().click();
    await expect(page).toHaveURL(/\/settings\/data$/);
    await expect(page.getByTestId('delete-account-button')).toBeVisible();
    await page.keyboard.press('Escape');
    await expectClosedOver(page, HOME, home);

    await page.goto('/terms');
    await page.locator('main a[href^="/settings/"]').first().click();
    await expect(page).toHaveURL(/\/settings\/\w+$/);
    await expect(settingsDialog(page)).toBeVisible();
    await page.keyboard.press('Escape');
    await expectClosedOver(page, HOME, home);
  });

  test('Search settings finds a setting by part of its name, opens its section and highlights it', async ({
    page,
  }) => {
    // Bank connection alerts show only while the server sends push.
    let publicKey: string | null = null;
    await page.route(`${API_URL}/notifications`, (route) =>
      route.fulfill({json: {publicKey, preferences: {bankConnections: true}}}),
    );
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/settings/appearance');
    const dialog = settingsDialog(page);
    const search = dialog.getByRole('searchbox', {name: 'Search settings'});
    const nav = dialog.getByRole('navigation', {name: 'Settings sections'});
    const results = dialog.getByRole('list', {name: 'Matching settings'}).getByRole('button');

    await search.fill('zzz');
    await expect(dialog.getByText('No setting matches.', {exact: true})).toBeVisible();
    await expect(nav).toHaveCount(0);
    await search.fill('bank conn');
    await expect(dialog.getByText('No setting matches.', {exact: true})).toBeVisible();

    publicKey = 'BExamplePublicKey';
    await search.fill('');
    await search.fill('bank conn');
    await expect(results).toHaveText([/^Bank connections\s*Notifications$/]);
    await results.click();
    await expect(page).toHaveURL(/\/settings\/notifications$/);
    await expect(page.locator('#setting-bank-connections')).toBeInViewport();

    await search.fill('PASS');
    await expect(results).toHaveText([/^Password\s*Security$/]);
    await results.click();

    await expect(page).toHaveURL(/\/settings\/security$/);
    await expect(search).toHaveValue('');
    await expect(nav).toBeVisible();
    const row = page.locator('#setting-password');
    await expect(row).toBeInViewport();
    // The row's wash comes and goes.
    const wash = () => row.evaluate((element) => getComputedStyle(element).backgroundImage);
    await expect.poll(wash).toContain('linear-gradient');
    await expect.poll(wash, {timeout: 5000}).toBe('none');
  });

  test('on a phone, Settings covers the screen over the page its gear is on and drills into each section', async ({
    page,
  }) => {
    await mockBankRefresh(page);
    await mockBankConnections(page, []);
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/accounts');
    const header = page.getByTestId('app-phone-header');
    await header.getByRole('link', {name: 'Settings', exact: true}).click();
    await expect(page).toHaveURL(/\/settings$/);
    const dialog = settingsDialog(page);
    await animationsSettled(dialog);
    expect(await boxOf(dialog)).toEqual({x: 0, y: 0, width: 390, height: 844});
    // Titled like any page, with the list's icons and group names level with that title.
    const title = dialog.getByRole('heading', {name: 'Settings', level: 1});
    await expect(title).toHaveCSS('font-size', '22px');
    const titleText = title.evaluate((element) => {
      const range = document.createRange();
      range.selectNodeContents(element);
      return range.getBoundingClientRect().x;
    });
    expect(
      (await boxOf(dialog.getByRole('link', {name: 'Profile'}).locator('svg').first())).x,
    ).toBe(await titleText);
    await expect(dialog.getByRole('heading', {level: 1})).toHaveText('Settings');
    const list = dialog.getByRole('navigation', {name: 'Settings sections'});
    await expect(list.getByRole('link')).toHaveText(SECTIONS.map((section) => section.label));
    await expectGroups(list);
    for (const link of await list.getByRole('link').all())
      expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);

    const backToList = dialog.getByRole('button', {name: 'Back to Settings'});
    for (const section of SECTIONS) {
      await list.getByRole('link', {name: new RegExp(`^${section.label}`)}).click();
      await expect(page).toHaveURL(new RegExp(`/settings/${section.path}$`));
      const heading = dialog.getByRole('heading', {level: 2, name: section.label, exact: true});
      await expect(heading).toBeVisible();
      await expect(heading).toHaveCSS('font-size', '22px');
      await expect(section.shows(page)).toBeVisible();
      await backToList.click();
      await expect(page).toHaveURL(/\/settings$/);
      await expect(list).toBeVisible();
    }

    await dialog.getByRole('searchbox', {name: 'Search settings'}).fill('time');
    await dialog.getByRole('button', {name: /^Time zone/}).click();
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await expect(page.getByTestId('edit-time-zone-button')).toBeInViewport();

    await dialog.getByRole('button', {name: 'Close Settings'}).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(header.getByRole('link', {name: 'Wisp home'})).toBeVisible();
  });

  test('on a phone, a Settings address opened afresh covers the screen and renders Home once Settings closes', async ({
    page,
    homePage,
  }) => {
    await mockEmptyHome(page);
    await mockBankRefresh(page);
    await mockBankConnections(page, []);
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/settings/profile');
    const dialog = settingsDialog(page);
    await expect(page.getByTestId('edit-name-button')).toBeVisible();
    await animationsSettled(dialog);
    // Settings hides the page from the accessibility tree, so the page's heading is found by tag.
    await expect(page.locator('main h1')).toHaveCount(0);

    await dialog.getByRole('button', {name: 'Close Settings'}).click();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(HOME);
    await expect(homePage.title).toBeVisible();
  });

  test('moves the phone tab bar marker as soon as another page opens', async ({page}) => {
    await mockEmptyHome(page);
    await mockBankRefresh(page);
    await mockBankConnections(page, []);
    await page.setViewportSize({width: 320, height: 700});
    await page.goto('/accounts');
    const tabBar = page.getByTestId('app-tab-bar');
    await expect.poll(() => currentLabels(tabBar)).toEqual(['Accounts']);

    await delayRouteCode(page);
    await tabBar.getByRole('link', {name: 'Home'}).click();
    await expect(page).toHaveURL(HOME);
    expect(await currentLabels(tabBar)).toEqual(['Home']);
  });
});
