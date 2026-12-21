import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {addDataSheet, expect, sidebar, test, transactionList} from '../../fixtures';
import {addHistory} from '../../utils/app-shell';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  layoutShifts,
  pageScroller,
  storeTheme,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

test.use({timezoneId: 'Europe/Amsterdam'});

const HOME = /^https?:\/\/[^/]+\/(?:\?|$)/;

type TabMotion = {name: string; end: number};

const recordTabMotion = (page: Page) =>
  page.addInitScript(() => {
    const started: TabMotion[] = [];
    Object.assign(window, {tabMotion: started});
    document.addEventListener('animationstart', (event) => {
      if (!event.animationName.startsWith('tab-')) return;
      const animation = (event.target as Element)
        .getAnimations()
        .find((running) => (running as CSSAnimation).animationName === event.animationName)!;
      const {delay, duration} = animation.effect!.getTiming();
      started.push({name: event.animationName, end: Number(delay) + Number(duration)});
    });
  });

const tabMotion = (page: Page) =>
  page.evaluate(() => (window as unknown as {tabMotion: TabMotion[]}).tabMotion);

const tabLook = (tab: Locator, label: string) =>
  tab.evaluate((link, name) => {
    const text = [...link.querySelectorAll('span')].find((span) => span.textContent === name)!;
    const icon = link.querySelector('svg')!.getBoundingClientRect();
    const pill = [...link.querySelectorAll<HTMLElement>('span[aria-hidden="true"]')].find(
      (span) => getComputedStyle(span).backgroundColor !== 'rgba(0, 0, 0, 0)',
    );
    const box = pill?.getBoundingClientRect();
    return {
      weight: getComputedStyle(text).fontWeight,
      colour: getComputedStyle(text).color,
      pill: box
        ? {
            width: Math.round(box.width),
            height: Math.round(box.height),
            centred:
              Math.abs(box.x + box.width / 2 - (icon.x + icon.width / 2)) < 1 &&
              Math.abs(box.y + box.height / 2 - (icon.y + icon.height / 2)) < 1,
          }
        : null,
    };
  }, label);

const phoneFrame = async (page: Page) => {
  const [header, scroller, tabBar] = await Promise.all([
    boxOf(page.getByTestId('app-phone-header')),
    boxOf(pageScroller(page)),
    boxOf(sidebar(page).phoneTabs),
  ]);
  return {
    top: header.y,
    underHeader: scroller.y - (header.y + header.height),
    overTabBar: tabBar.y - (scroller.y + scroller.height),
  };
};

test.describe('on a touch phone', () => {
  test.use({hasTouch: true, isMobile: true});

  test('the phone tabs name every page and mark the open one, and a pressed tab shrinks its icon', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await addHistory(page, bankData);
    await recordTabMotion(page);
    await page.goto('/');

    const tabBar = sidebar(page).phoneTabs;
    await expect(sidebar(page).panel).toBeHidden();
    const tabs = tabBar.getByRole('link');
    await expect(tabs).toHaveCount(4);
    for (const [index, name] of [
      'Home',
      'Transactions, 3 uncategorized',
      'Insights',
      'Accounts',
    ].entries())
      await expect(tabs.nth(index)).toHaveAccessibleName(name);

    const homeTab = tabBar.getByRole('link', {name: 'Home'});
    const insightsTab = tabBar.getByRole('link', {name: 'Insights'});
    const open = await tabLook(homeTab, 'Home');
    expect(open).toMatchObject({weight: '600', pill: {width: 56, height: 28, centred: true}});
    const other = await tabLook(insightsTab, 'Insights');
    expect(other).toMatchObject({weight: '500', pill: null});
    expect(other.colour).not.toBe(open.colour);
    expect(await tabMotion(page)).toEqual([]);
    await homeTab.hover();
    await page.mouse.down();
    await expect
      .poll(() =>
        homeTab.locator('[data-tab-icon]').evaluate((icon) => getComputedStyle(icon).transform),
      )
      .toBe('matrix(0.92, 0, 0, 0.92, 0, 0)');
    await page.mouse.up();
  });

  for (const {label, url, from, motion} of [
    {label: 'Transactions', url: /\/transactions(?:\?|$)/, from: '/', motion: 'tab-line-print'},
    {label: 'Insights', url: /\/insights(?:\?|$)/, from: '/', motion: 'tab-bar-grow'},
    {label: 'Accounts', url: /\/accounts(?:\?|$)/, from: '/', motion: 'tab-column-rise'},
    {label: 'Home', url: HOME, from: '/accounts', motion: 'tab-house-land'},
  ]) {
    test(`the ${label} tab opens its page and marks it, with arrival motions that end within 300ms`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width: 390, height: 844});
      await addHistory(page, bankData);
      await recordTabMotion(page);
      await page.goto(from);
      const tabBar = sidebar(page).phoneTabs;
      await expect(tabBar.locator('[aria-current="page"]')).toHaveCount(1);
      const tab = tabBar.getByRole('link', {name: new RegExp(`^${label}`)});
      await expect(tab).not.toHaveAttribute('aria-current', 'page');
      await tab.click();
      await expect(page).toHaveURL(url);
      await expect(tab).toHaveAttribute('aria-current', 'page');
      await animationsSettled(tab);
      expect((await boxOf(tab)).height).toBeGreaterThanOrEqual(44);
      expect(await tabLook(tab, label)).toMatchObject({weight: '600', pill: {centred: true}});
      const motions = await tabMotion(page);
      expect(motions.map(({name}) => name)).toEqual(
        expect.arrayContaining(['tab-pill-grow', motion]),
      );
      expect(motions.filter(({end}) => end >= 300)).toEqual([]);
    });
  }

  test("Home's title row opens Add data over Home", async ({page, bankData}) => {
    await page.setViewportSize({width: 390, height: 844});
    await addHistory(page, bankData);
    await page.goto('/');
    const header = page.getByTestId('app-phone-header');
    await header.getByRole('button', {name: 'Add data'}).click();
    const sheet = addDataSheet(page).root;
    await expect(sheet.getByRole('heading', {name: 'Add data'})).toBeVisible();
    await expect(page).toHaveURL(HOME);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
  });

  test("Home's title row opens Settings with no tab marked", async ({page, bankData}) => {
    await page.setViewportSize({width: 390, height: 844});
    await addHistory(page, bankData);
    await page.goto('/');
    const tabBar = sidebar(page).phoneTabs;
    await expect(tabBar.getByRole('link', {name: 'Home'})).toHaveAttribute('aria-current', 'page');
    await page.getByTestId('app-phone-header').getByRole('link', {name: 'Settings'}).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(tabBar.locator('[aria-current="page"]')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });

  async function phoneTransactions(page: Page, bankData: BankData) {
    await page.setViewportSize({width: 390, height: 844});
    await addHistory(page, bankData);
    await page.goto('/transactions');
    const header = page.getByTestId('app-phone-header');
    const scroller = pageScroller(page);
    await expect(transactionList(page).dayHeadings.first()).toBeVisible();
    return {
      header,
      title: header.getByRole('heading', {name: 'Transactions', level: 1}),
      totals: transactionList(page).totals,
      tabBar: sidebar(page).phoneTabs,
      scroller,
      scrollTop: () => scroller.evaluate((element) => element.scrollTop),
    };
  }

  test('a phone list scrolls between its title row and the tab bar, which stay in place, and the title row gains a hairline', async ({
    page,
    bankData,
  }) => {
    const {header, title, totals, scroller, scrollTop} = await phoneTransactions(page, bankData);
    await expect(totals).toBeVisible();
    const [titleAtTop, totalsAtTop] = [await boxOf(title), await boxOf(totals)];
    const hairline = () =>
      header.evaluate((element) => getComputedStyle(element).borderBottomColor);
    expect(await hairline()).toBe('rgba(0, 0, 0, 0)');
    expect(await phoneFrame(page)).toEqual({
      top: 0,
      underHeader: 0,
      overTabBar: totalsAtTop.height,
    });

    await scroller.evaluate((element) => element.scrollTo(0, 300));
    await expect.poll(scrollTop).toBe(300);
    expect(layoutShifts(titleAtTop, await boxOf(title))).toEqual([]);
    expect(layoutShifts(totalsAtTop, await boxOf(totals))).toEqual([]);
    await expect.poll(hairline).toBe(await themeColour(page, 'border'));
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
    ).toBe(0);
  });

  test("on a phone, another tab opens at its top, and Back returns to a scrolled list's place", async ({
    page,
    bankData,
  }) => {
    const {header, totals, tabBar, scroller, scrollTop} = await phoneTransactions(page, bankData);
    await scroller.evaluate((element) => element.scrollTo(0, 300));
    await expect.poll(scrollTop).toBe(300);
    await tabBar.getByRole('link', {name: 'Accounts'}).click();
    await expect(page.getByRole('heading', {level: 1})).toHaveText('Accounts');
    expect(await scrollTop()).toBe(0);
    expect(await phoneFrame(page)).toEqual({top: 0, underHeader: 0, overTabBar: 0});
    await header.getByRole('button', {name: 'Add data'}).click();
    await expect(addDataSheet(page).root).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(addDataSheet(page).root).toBeHidden();
    await page.goBack();
    await expect(totals).toBeVisible();
    await expect.poll(scrollTop).toBe(300);
    await tabBar.getByRole('link', {name: /^Transactions/}).click();
    await expect.poll(scrollTop).toBe(0);
  });

  test('offline, the phone title row shows an Offline icon after More, and the title keeps its place', async ({
    page,
    bankData,
    context,
  }) => {
    const {header, title} = await phoneTransactions(page, bankData);
    const titleAtTop = await boxOf(title);
    await context.setOffline(true);
    const offline = header.getByRole('status').filter({hasText: /^Offline/});
    await expect(offline).toBeVisible();
    const [icon, more] = [
      await boxOf(offline),
      await boxOf(header.getByRole('button', {name: 'More'})),
    ];
    expect(icon.width).toBeLessThan(20);
    expect(icon.x).toBeGreaterThanOrEqual(more.x + more.width);
    const corner = ({x, y}: {x: number; y: number}) => ({x, y});
    expect(layoutShifts(corner(titleAtTop), corner(await boxOf(title)))).toEqual([]);
    await context.setOffline(false);
  });

  test('a phone turned sideways shows the list with no space kept under the title row or over the tab bar, down to its totals', async ({
    page,
    bankData,
  }) => {
    const {totals, scroller} = await phoneTransactions(page, bankData);
    await page.setViewportSize({width: 667, height: 375});
    await expect.poll(() => phoneFrame(page)).toEqual({top: 0, underHeader: 0, overTabBar: 0});
    await expect(totals).not.toBeInViewport();
    await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await expect(totals).toBeInViewport({ratio: 1});
  });

  test('on a phone, Help shows its own header alone, and the offline label above it while Wisp is offline', async ({
    page,
    bankData,
    context,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await addHistory(page, bankData);
    await page.goto('/help');
    const header = page.getByTestId('app-phone-header');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await expect(header).toBeHidden();
    expect((await boxOf(pageScroller(page))).y).toBe(0);
    await context.setOffline(true);
    await expect(header.getByRole('status')).toBeInViewport({ratio: 1});
    await context.setOffline(false);
  });
});

test.describe('on a touch screen that widens past the tab bar', () => {
  test.use({hasTouch: true, isMobile: true});

  test('the tab bar shown again marks the open tab without an arrival, after one played or a move in the sidebar', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await addHistory(page, bankData);
    await recordTabMotion(page);
    await page.goto('/');
    const tabBar = sidebar(page).phoneTabs;
    await tabBar.getByRole('link', {name: 'Insights'}).click();
    await expect(page).toHaveURL(/\/insights(?:\?|$)/);
    await expect.poll(async () => (await tabMotion(page)).length).toBeGreaterThan(0);
    await animationsSettled(tabBar);
    await page.evaluate(() => {
      (window as unknown as {tabMotion: TabMotion[]}).tabMotion.length = 0;
    });
    await page.setViewportSize({width: 1024, height: 844});
    await expect(tabBar).toBeHidden();
    await sidebar(page)
      .panel.getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: /^Accounts/})
      .click();
    await expect(page).toHaveURL(/\/accounts(?:\?|$)/);
    await page.setViewportSize({width: 390, height: 844});
    await expect(tabBar).toBeVisible();
    await expect(tabBar.getByRole('link', {name: /^Accounts/})).toHaveAttribute(
      'aria-current',
      'page',
    );
    await page.evaluate(
      () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve))),
    );
    expect(await tabMotion(page)).toEqual([]);
  });
});

test('with reduced motion, a phone tab marks the open page without moving', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await addHistory(page, bankData);
  await recordTabMotion(page);
  await page.goto('/');
  const insights = sidebar(page).phoneTabs.getByRole('link', {name: 'Insights'});
  await insights.click();
  await expect(insights).toHaveAttribute('aria-current', 'page');
  expect(await tabLook(insights, 'Insights')).toMatchObject({weight: '600', pill: {centred: true}});
  expect(await tabMotion(page)).toEqual([]);
});

const ANDROID =
  'Mozilla/5.0 (Linux; Android 15; Pixel 9) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/142.0.0.0 Mobile Safari/537.36';
const IPHONE =
  'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1';
const EDGE_TO_EDGE = /(?:^|,)\s*viewport-fit=cover\s*(?:,|$)/;

async function openDarkPhoneHome(page: Page, bankData: Parameters<typeof addHistory>[1]) {
  await page.setViewportSize({width: 390, height: 844});
  await storeTheme(page, 'dark');
  await addHistory(page, bankData);
  await page.goto('/');
  await expectTheme(page, 'dark');
  await expect(sidebar(page).phoneTabs).toBeVisible();
}

test.describe('on an Android phone', () => {
  test.use({userAgent: ANDROID, isMobile: true, hasTouch: true});

  test('upright, the tab bar runs under the gesture bar in the page colour, with the tabs above it', async ({
    page,
    bankData,
    browserName,
  }) => {
    // Playwright: only Chromium emulates a phone's screen orientation and insets.
    test.skip(browserName !== 'chromium', 'Android runs Chromium');
    await openDarkPhoneHome(page, bankData);
    // Android: leaves the strip under its gesture bar to the page only when it draws edge to edge; otherwise Android
    // paints that strip itself, light even in dark mode.
    const viewport = page.locator('meta[name="viewport"]');
    await expect(viewport).toHaveAttribute('content', EDGE_TO_EDGE);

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

    const tabBar = sidebar(page).phoneTabs;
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
    await expect.poll(() => phoneFrame(page)).toEqual({top: 0, underHeader: 0, overTabBar: 0});
  });
});

test("the manifest names no theme colour, leaving an installed app's navigation bar to the phone's theme", async ({
  page,
  bankData,
}) => {
  // Android: colours an installed app's navigation bar with the manifest's theme colour, which has no dark variant;
  // without one the bar follows the phone's own setting. The status bar takes the page's per-scheme theme-color tags.
  await addHistory(page, bankData);
  await page.goto('/');
  const href = await page.locator('link[rel="manifest"]').getAttribute('href');
  const response = await page.request.get(new URL(href!, page.url()).href);
  const manifest = (await response.json()) as Record<string, unknown>;
  expect(manifest.display).toBe('standalone');
  expect(manifest).not.toHaveProperty('theme_color');
});

test("a phone's status bar takes the colour of the page under it, signed in and signed out, in either scheme", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await addHistory(page, bankData);
  await page.goto('/');
  await expect(sidebar(page).phoneTabs).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-restricted-syntax -- the status bar follows the system scheme, which this test sets.
    await page.emulateMedia({colorScheme});
    await page.reload();
    await expect(sidebar(page).phoneTabs).toBeVisible();
    const {status, shown} = await statusBar(page);
    expect(status, colorScheme).toBe(shown);
  }
  const signedIn = await statusBar(page);
  await page.context().clearCookies();
  await page.goto('/login');
  await expect(sidebar(page).phoneTabs).toHaveCount(0);
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-restricted-syntax -- the status bar follows the system scheme, which this test sets.
    await page.emulateMedia({colorScheme});
    await page.reload();
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    const {status, shown} = await statusBar(page);
    expect(status, colorScheme).toBe(shown);
  }
  expect((await statusBar(page)).status).not.toBe(signedIn.status);
});

const statusBar = (page: Page) =>
  page.evaluate(() => {
    const tag = [...document.querySelectorAll<HTMLMetaElement>('meta[name="theme-color"]')].find(
      (meta) => !meta.media || matchMedia(meta.media).matches,
    )!;
    const probe = document.createElement('span');
    probe.style.color = tag.content;
    document.body.append(probe);
    const status = getComputedStyle(probe).color;
    probe.remove();
    return {status, shown: getComputedStyle(document.documentElement).backgroundColor};
  });

test.describe('on an iPhone', () => {
  test.use({userAgent: IPHONE});

  // iOS: fills the strip under the home indicator with the page colour itself; edge to edge would also put
  // content under the camera cutout of a phone held sideways.
  test('the page stays inside the safe area, leaving the home-indicator strip and camera cutout to the phone', async ({
    page,
    bankData,
  }) => {
    await openDarkPhoneHome(page, bankData);
    await expect(page.locator('meta[name="viewport"]')).not.toHaveAttribute(
      'content',
      EDGE_TO_EDGE,
    );
  });
});
