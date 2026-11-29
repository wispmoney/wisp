import type {Page} from '@playwright/test';

import {HOME_REVIEW_COUNTS, mockSyntheticHome} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {mockEmptyRecurringLists, mockJson} from '../../utils/api-mocks';
import {boxOf, expectNoHorizontalOverflow, nativeScrollers} from '../../utils/layout';

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

/** Every page the shell reaches answers from mocks, so nothing reaches a shared API. */
async function mockPages(page: Page) {
  await mockSyntheticHome(page, {reviewCounts: {...HOME_REVIEW_COUNTS, needsAttention: 3}});
  await mockEmptyRecurringLists(page);
  await mockJson(page, '**/bank-connections/aspsps', []);
  await mockJson(page, '**/notifications', {publicKey: null, preferences: {bankConnections: true}});
}

const HOME = /^https?:\/\/[^/]+\/(?:\?|$)/;
const desktopPages = [
  {
    label: 'Transactions',
    url: /\/transactions(?:\?|$)/,
    heading: 'Transactions',
    title: 'Transactions · Wisp',
  },
  {label: 'Insights', url: /\/insights(?:\?|$)/, heading: 'Insights', title: 'Insights · Wisp'},
  {label: 'Recurring', url: /\/recurring(?:\?|$)/, heading: 'Recurring', title: 'Recurring · Wisp'},
  {label: 'Accounts', url: /\/accounts(?:\?|$)/, heading: 'Accounts', title: 'Accounts · Wisp'},
  {label: 'Home', url: HOME, heading: null, title: 'Wisp'},
];

test('the desktop sidebar reaches every page under its own tab title, collapses for good and opens Settings', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await mockPages(page);
  await page.goto('/');

  const sidebar = page.getByTestId('app-sidebar');
  const nav = sidebar.getByRole('navigation', {name: 'Primary'});
  await expect(page.getByTestId('app-tab-bar')).toBeHidden();
  await expect(sidebar.getByRole('button', {name: 'Add data'})).toBeVisible();
  // Plan is shown for later, not reachable.
  await expect(sidebar.getByText('Plan')).toBeVisible();
  await expect(sidebar.getByText('Coming soon')).toBeVisible();
  await expect(sidebar.getByRole('link', {name: /Plan/})).toHaveCount(0);
  await expect(sidebar.getByText('Example Owner')).toBeVisible();
  await expect(sidebar.getByText('owner@example.com')).toBeVisible();
  await expect(sidebar.getByRole('link', {name: 'Transactions, 3 to check'})).toBeVisible();

  for (const {label, url, heading, title} of desktopPages) {
    const link = nav.getByRole('link', {name: new RegExp(`^${label}`)});
    await link.click();
    await expect(page).toHaveURL(url);
    await expect(page).toHaveTitle(title);
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    if (heading) await expect(page.getByRole('heading', {level: 1})).toHaveText(heading);
  }

  // Collapsed, the sidebar keeps its icons and their names, and this device remembers it.
  const wide = (await boxOf(page.getByTestId('app-sidebar'))).width;
  await sidebar.getByRole('button', {name: 'Collapse sidebar'}).click();
  await expect(sidebar.getByRole('button', {name: 'Expand sidebar'})).toBeVisible();
  await expect(sidebar.getByText('owner@example.com')).toBeHidden();
  await expect
    .poll(async () => (await boxOf(page.getByTestId('app-sidebar'))).width)
    .toBeLessThan(wide / 3);
  await page.reload();
  await expect(sidebar.getByRole('button', {name: 'Expand sidebar'})).toBeVisible();
  await expect(nav.getByRole('link', {name: 'Home'})).toHaveAttribute('aria-current', 'page');
  await nav.getByRole('link', {name: 'Insights'}).click();
  await expect(page).toHaveURL(/\/insights(?:\?|$)/);

  await sidebar.getByRole('link', {name: 'Settings'}).click();
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await expect(page).toHaveTitle('Settings · Wisp');
  await expect(page.getByRole('heading', {level: 1})).toHaveText('Settings');
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(0);

  await sidebar.getByRole('button', {name: 'Expand sidebar'}).click();
  await page.reload();
  await expect(sidebar.getByRole('button', {name: 'Collapse sidebar'})).toBeVisible();
});

test("in a short desktop window, the sidebar and a dialog too tall for it scroll in the app's own scrollbar", async ({
  page,
}) => {
  await page.setViewportSize({width: 1280, height: 320});
  await mockPages(page);
  await page.goto('/settings/profile');

  const overflows = (element: Element) => element.scrollHeight > element.clientHeight;
  const sidebar = page.getByTestId('app-sidebar').locator('[data-radix-scroll-area-viewport]');
  await expect.poll(() => sidebar.evaluate(overflows)).toBe(true);
  expect(await nativeScrollers(page)).toEqual([]);

  await page.getByTestId('edit-time-zone-button').click();
  const dialog = page.getByRole('dialog', {name: 'Time zone'});
  await expect
    .poll(() => dialog.locator('[data-radix-scroll-area-viewport]').first().evaluate(overflows))
    .toBe(true);
  expect(await nativeScrollers(page)).toEqual([]);
});

test('the phone tabs reach every page, with Settings and Add data in the header', async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await mockPages(page);
  await page.goto('/');

  const tabBar = page.getByTestId('app-tab-bar');
  await expect(page.getByTestId('app-sidebar')).toBeHidden();
  // A screen reader hears each tab's label, Transactions with its To check count; the count badge itself is hidden.
  const tabs = tabBar.getByRole('link');
  await expect(tabs).toHaveCount(4);
  for (const [index, name] of [
    'Home',
    'Transactions, 3 to check',
    'Insights',
    'Accounts',
  ].entries())
    await expect(tabs.nth(index)).toHaveAccessibleName(name);

  for (const {label, url} of [
    {label: 'Transactions', url: /\/transactions(?:\?|$)/},
    {label: 'Insights', url: /\/insights(?:\?|$)/},
    {label: 'Accounts', url: /\/accounts(?:\?|$)/},
    {label: 'Home', url: HOME},
  ]) {
    const tab = tabBar.getByRole('link', {name: new RegExp(`^${label}`)});
    await tab.click();
    await expect(page).toHaveURL(url);
    await expect(tab).toHaveAttribute('aria-current', 'page');
    expect((await boxOf(tab)).height).toBeGreaterThanOrEqual(44);
  }

  const header = page.getByTestId('app-phone-header');
  // With file import off, Add data opens on its one way in, over the page.
  await header.getByRole('button', {name: 'Add data'}).click();
  const sheet = page.getByTestId('add-data-sheet');
  await expect(sheet.getByRole('heading', {name: 'Connect a bank'})).toBeVisible();
  await expect(page).toHaveURL(HOME);
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await header.getByRole('link', {name: 'Settings'}).click();
  await expect(page).toHaveURL(/\/settings$/);
  await expect(tabBar.locator('[aria-current="page"]')).toHaveCount(0);

  // The page reserves room for the fixed tab bar, so the last content is never hidden behind it.
  const mainPadding = await page
    .locator('main')
    .evaluate((main) => parseFloat(getComputedStyle(main).paddingBottom));
  expect(mainPadding).toBeGreaterThanOrEqual((await boxOf(tabBar)).height);
  await expectNoHorizontalOverflow(page);
});

const ANDROID =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const EDGE_TO_EDGE = /(?:^|,)\s*viewport-fit=cover\s*(?:,|$)/;

/** Opens Home on a dark-mode phone screen. */
async function openDarkPhoneHome(page: Page) {
  await page.setViewportSize({width: 390, height: 844});
  await page.addInitScript(() => localStorage.setItem('vite-ui-theme', 'dark'));
  await mockPages(page);
  await page.goto('/');
  await expect(page.locator('html')).toHaveClass(/\bdark\b/);
  await expect(page.getByTestId('app-tab-bar')).toBeVisible();
}

test.describe('on an Android phone', () => {
  test.use({userAgent: ANDROID, isMobile: true, hasTouch: true});

  test('upright, the tab bar runs under the gesture bar in the page colour, with the tabs above it', async ({
    page,
    browserName,
  }) => {
    // Android browsers are Chromium, the only engine here that can emulate a phone's screen orientation and insets.
    test.skip(browserName !== 'chromium', 'Android runs Chromium');
    await openDarkPhoneHome(page);
    // Android leaves the strip under its gesture bar to the page only when it draws edge to edge; otherwise Android
    // paints that strip itself, light even in dark mode.
    const viewport = page.locator('meta[name="viewport"]');
    await expect(viewport).toHaveAttribute('content', EDGE_TO_EDGE);

    // Held sideways, the page stays clear of the camera cutout on the screen's side, even in a split-screen pane that
    // is taller than it is wide; upright again, it draws edge to edge.
    const cdp = await page.context().newCDPSession(page);
    const screenAt = (width: number, height: number, sideways: boolean) =>
      cdp.send('Emulation.setDeviceMetricsOverride', {
        width,
        height,
        deviceScaleFactor: 1,
        mobile: true,
        screenOrientation: sideways
          ? {type: 'landscapePrimary', angle: 90}
          : {type: 'portraitPrimary', angle: 0},
      });
    await screenAt(844, 390, true);
    await expect(viewport).not.toHaveAttribute('content', EDGE_TO_EDGE);
    await screenAt(390, 844, false);
    await expect(viewport).toHaveAttribute('content', EDGE_TO_EDGE);
    await screenAt(320, 390, true);
    await expect(viewport).not.toHaveAttribute('content', EDGE_TO_EDGE);
    await screenAt(390, 844, false);
    await expect(viewport).toHaveAttribute('content', EDGE_TO_EDGE);

    const inset = 34;
    await cdp.send('Emulation.setSafeAreaInsetsOverride', {insets: {bottom: inset}});

    const tabBar = page.getByTestId('app-tab-bar');
    const home = tabBar.getByRole('link', {name: 'Home'});
    await expect
      .poll(async () => {
        const [bar, tab] = await Promise.all([boxOf(tabBar), boxOf(home)]);
        return {
          belowBar: 844 - (bar.y + bar.height),
          belowTabs: Math.round(bar.y + bar.height - (tab.y + tab.height)),
        };
      })
      .toEqual({belowBar: 0, belowTabs: inset});
    // The strip shows the dark page colour: the bar's colour, checked against a probe of the page's background token.
    const colours = await tabBar.evaluate((nav) => {
      const probe = document.createElement('span');
      probe.className = 'bg-background';
      document.body.append(probe);
      const page = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return {bar: getComputedStyle(nav).backgroundColor, page};
    });
    expect(colours.page).not.toBe('rgba(0, 0, 0, 0)');
    expect(colours.bar).toBe(colours.page);
    // The page's last content stays above the tabs and the strip.
    const mainPadding = await page
      .locator('main')
      .evaluate((main) => parseFloat(getComputedStyle(main).paddingBottom));
    expect(mainPadding).toBeGreaterThanOrEqual((await boxOf(tabBar)).height);
  });
});

test("the manifest names no theme colour, leaving an installed app's navigation bar to the phone's theme", async ({
  page,
}) => {
  // Android colours an installed app's navigation bar with the manifest's theme colour, which has no dark variant;
  // without one the bar follows the phone's own setting. The status bar takes the page's per-scheme theme-color tags.
  await mockPages(page);
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const response = await page.request.get(new URL(href!, page.url()).href);
  const manifest = (await response.json()) as Record<string, unknown>;
  expect(manifest.display).toBe('standalone');
  expect(manifest).not.toHaveProperty('theme_color');
  const themeColorMedia = await page
    .locator('meta[name="theme-color"]')
    .evaluateAll((tags) => tags.map((tag) => tag.getAttribute('media')));
  expect(themeColorMedia).toEqual([
    '(prefers-color-scheme: light)',
    '(prefers-color-scheme: dark)',
  ]);
});

test.describe('on an iPhone', () => {
  test.use({userAgent: IPHONE});

  // iPhones fill the strip under the home indicator with the page colour themselves; edge to edge would also put
  // content under the camera cutout of a phone held sideways.
  test('the page stays inside the safe area, leaving the home-indicator strip and camera cutout to the phone', async ({
    page,
  }) => {
    await openDarkPhoneHome(page);
    await expect(page.locator('meta[name="viewport"]')).not.toHaveAttribute(
      'content',
      EDGE_TO_EDGE,
    );
  });
});

test('old Connections, Transactions, merchants and recurring links open the pages that hold them', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await mockPages(page);

  await page.goto('/bank-connections?result=cancelled');
  await expect(page).toHaveURL(/\/accounts(?:\?|$)/);
  await expect(
    page
      .getByTestId('add-data-sheet')
      .getByRole('heading', {name: "You didn't finish at your bank"}),
  ).toBeVisible();
  await page.keyboard.press('Escape');

  await page.goto('/bank-transactions?search=Example%20Market');
  await expect(page).toHaveURL(/\/transactions\?search=Example(?:\+|%20)Market$/);
  await expect(page.getByTestId('bank-transactions-search')).toHaveValue('Example Market');

  // A merchant or series link over any page opens Insights or Recurring with it.
  await page.goto('/transactions?merchants=open');
  await expect(page).toHaveURL(/\/insights$/);
  await expect(page.getByRole('heading', {name: 'Insights', level: 1})).toBeVisible();
  const series = 'a'.repeat(32);
  await page.goto(`/?recurring=open&series=${series}`);
  await expect(page).toHaveURL(`/recurring?series=${series}`);
});
