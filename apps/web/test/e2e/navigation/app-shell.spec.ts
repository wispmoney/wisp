import type {Locator, Page} from '@playwright/test';

import {HOME_REVIEW_COUNTS, mockSyntheticHome} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {mockEmptyRecurringLists, mockJson} from '../../utils/api-mocks';
import {
  animationsSettled,
  boxOf,
  contentCard,
  effectiveOpacity,
  expectNoHorizontalOverflow,
  expectTheme,
  layoutShifts,
  storeTheme,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {settingsDialog} from '../../utils/settings';

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

/** Every page the shell reaches answers from mocks, so nothing reaches a shared API. */
async function mockPages(page: Page) {
  await mockSyntheticHome(page, {reviewCounts: {...HOME_REVIEW_COUNTS, uncategorized: 3}});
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

/** The content card's box and colour, and whether its viewport or the window scrolls. */
const cardState = (page: Page) =>
  contentCard(page).evaluate((card) => {
    const {x, y, width, height} = card.getBoundingClientRect();
    const viewport = card.querySelector('[data-page-scroller]')!;
    return {
      box: {x, y, width, height},
      colour: getComputedStyle(card).backgroundColor,
      border: getComputedStyle(card).borderTopWidth,
      scrolls: viewport.scrollHeight > viewport.clientHeight,
      windowScrolls: document.documentElement.scrollHeight > window.innerHeight,
    };
  });

test('the desktop sidebar reaches every page under its own tab title beside the content card, collapses for good and opens Settings', async ({
  page,
}) => {
  // Low enough that Home, two columns of rows, is longer than the window.
  await page.setViewportSize({width: 1440, height: 560});
  await mockPages(page);
  await page.goto('/');

  const sidebar = page.getByTestId('app-sidebar');
  const nav = sidebar.getByRole('navigation', {name: 'Primary'});
  await expect(page.getByTestId('app-tab-bar')).toBeHidden();
  // Open, the sidebar shows the logo's horizontal lockup: the 24px symbol, then the outlined wordmark.
  const homeLink = sidebar.getByRole('link', {name: 'Wisp home'});
  const symbol = homeLink.locator('svg').first();
  const wordmark = homeLink.locator('svg').nth(1);
  const symbolOpen = await boxOf(symbol);
  expect(symbolOpen).toMatchObject({width: 24, height: 24});
  await expect(wordmark).toBeVisible();
  const controlsOpen = await sidebarControls(sidebar);
  await expect(sidebar.getByRole('button', {name: 'Add data'})).toBeVisible();
  await expect(sidebar.getByText('Plan')).toBeVisible();
  await expect(sidebar.getByText('Coming soon')).toBeVisible();
  expect(await effectiveOpacity(sidebar.getByText('Coming soon'))).toBe(1);
  expect(await effectiveOpacity(sidebar.getByText('Plan', {exact: true}))).toBeLessThan(1);
  await expect(sidebar.getByRole('link', {name: /Plan/})).toHaveCount(0);
  await expect(sidebar.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
  // The footer holds Settings alone, as an item like the pages above it; the account isn't named in the sidebar.
  const footer = sidebar.locator('[data-sidebar="footer"]');
  await expect(footer.getByRole('link')).toHaveText(['Settings']);
  await expect(footer.getByRole('button')).toHaveCount(0);
  await expect(sidebar.getByText('owner@example.com')).toHaveCount(0);

  // Home is longer than the window: the content scrolls inside its card, 8px from the window's edges, and the window
  // stays put.
  const wide = (await boxOf(page.getByTestId('app-sidebar'))).width;
  const card = await cardState(page);
  expect(card).toMatchObject({
    box: {x: wide, y: 8, width: 1440 - wide - 8, height: 560 - 16},
    border: '1px',
    scrolls: true,
    windowScrolls: false,
  });
  // With a mouse the card scrolls under the shared ScrollArea bar, by the wheel as well, never the window.
  const viewport = page.locator('[data-page-scroller]');
  expect(await viewport.evaluate((element) => getComputedStyle(element).scrollbarWidth)).toBe(
    'none',
  );
  await expect(cardScrollbar(page)).toBeVisible();
  // Its thumb rests 6px wide in its own colour against the bar's edge; while the 10px bar is hovered or the thumb
  // dragged, it widens inward to fill the bar and darkens to the colour of operable controls.
  const bar = cardScrollbar(page);
  const thumb = bar.locator('div');
  const thumbFit = async () => {
    const [strip, box] = await Promise.all([boxOf(bar), boxOf(thumb)]);
    return {bar: strip.width, thumb: box.width, edge: strip.x + strip.width - (box.x + box.width)};
  };
  const thumbIs = (colour: string) =>
    thumb.evaluate((element, colour) => {
      const probe = document.createElement('div');
      probe.style.backgroundColor = `var(${colour})`;
      element.append(probe);
      const expected = getComputedStyle(probe).backgroundColor;
      probe.remove();
      return getComputedStyle(element).backgroundColor === expected;
    }, colour);
  expect(await thumbIs('--color-scrollbar-thumb')).toBe(true);
  expect(await thumbIs('--color-input')).toBe(false);
  expect(await thumbFit()).toEqual({bar: 10, thumb: 6, edge: 0});
  const [strip, resting] = await Promise.all([boxOf(bar), boxOf(thumb)]);
  await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height - 20);
  await expect.poll(thumbFit).toEqual({bar: 10, thumb: 10, edge: 0});
  await expect.poll(() => thumbIs('--color-input')).toBe(true);
  await page.mouse.move(strip.x - 200, strip.y + strip.height / 2);
  await expect.poll(thumbFit).toEqual({bar: 10, thumb: 6, edge: 0});
  await page.mouse.move(resting.x + 3, resting.y + resting.height / 2);
  await page.mouse.down();
  await page.mouse.move(strip.x - 200, resting.y + resting.height / 2);
  await expect.poll(thumbFit).toEqual({bar: 10, thumb: 10, edge: 0});
  await page.mouse.up();
  await viewport.evaluate((element) => element.scrollTo({top: 0}));
  await viewport.hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  expect(await page.evaluate(() => window.scrollY)).toBe(0);
  // The open page's item is raised on the card's colour, inside a hairline.
  const raised = (link: Locator) =>
    link.evaluate((element) => ({
      colour: getComputedStyle(element).backgroundColor,
      border: getComputedStyle(element).borderTopColor,
    }));
  const home = await raised(nav.getByRole('link', {name: 'Home'}));
  expect(home.colour).toBe(card.colour);
  expect(home.border).not.toBe((await raised(nav.getByRole('link', {name: 'Insights'}))).border);
  for (const {label, url, heading, title} of desktopPages) {
    const link = nav.getByRole('link', {name: new RegExp(`^${label}`)});
    await link.click();
    await expect(page).toHaveURL(url);
    await expect(page).toHaveTitle(title);
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    if (heading) await expect(page.getByRole('heading', {level: 1})).toHaveText(heading);
    // A page's content starts 24px inside the card's hairline, at the top and at the side.
    if (label === 'Insights' || label === 'Recurring') {
      const [title, inside] = await Promise.all([
        boxOf(page.getByRole('heading', {level: 1})),
        boxOf(page.locator('[data-page-scroller]')),
      ]);
      expect({top: title.y - inside.y, left: title.x - inside.x}, label).toEqual({
        top: 24,
        left: 24,
      });
    }
  }

  await sidebar.getByRole('button', {name: 'Collapse sidebar'}).click();
  const expand = sidebar.getByRole('button', {name: 'Expand sidebar'});
  await expect(expand).toBeVisible();
  // Collapsed, the header holds the symbol alone, exactly where it was; every control below keeps its icon's place,
  // its top and its height, so only the width changes.
  await expect(homeLink).toHaveCount(0);
  await expect(sidebar.locator('[data-sidebar="trigger"]')).toHaveCount(0);
  await expect
    .poll(async () => {
      const box = await boxOf(expand.locator('svg').first());
      return [box.x - symbolOpen.x, box.y - symbolOpen.y, box.width - symbolOpen.width].every(
        (change) => Math.abs(change) <= 0.5,
      );
    })
    .toBe(true);
  await expect.poll(() => sidebarControls(sidebar)).toEqual(controlsOpen);
  // Collapsed, Settings is its icon alone.
  await expect
    .poll(async () => (await boxOf(footer.getByRole('link', {name: 'Settings'}))).width)
    .toBe(36);
  await expect
    .poll(async () => (await boxOf(page.getByTestId('app-sidebar'))).width)
    .toBeLessThan(wide / 3);
  // The card widens into the room the sidebar gave up.
  await expect
    .poll(async () => {
      const [narrow, {box}] = await Promise.all([
        boxOf(page.getByTestId('app-sidebar')),
        cardState(page),
      ]);
      return {...box, x: box.x - narrow.width, width: box.width + narrow.width};
    })
    .toEqual({x: 0, y: 8, width: 1440 - 8, height: 560 - 16});
  await page.reload();
  await expect(sidebar.getByRole('button', {name: 'Expand sidebar'})).toBeVisible();
  await nav.getByRole('link', {name: 'Insights'}).click();
  await expect(page).toHaveURL(/\/insights(?:\?|$)/);

  await sidebar.getByRole('link', {name: 'Settings'}).click();
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await expect(page).toHaveTitle('Settings · Wisp');
  await expect(settingsDialog(page)).toBeVisible();
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(0);
  await settingsDialog(page).getByRole('button', {name: 'Close Settings'}).click();
  await expect(page).toHaveURL(/\/insights(?:\?|$)/);

  // Under the pointer, the symbol gives way to the expand icon in the same box, and a click opens the sidebar.
  const [logo, expandIcon] = [expand.locator('svg').first(), expand.locator('svg').nth(1)];
  await expect(expandIcon).toBeHidden();
  await expand.hover();
  await expect(logo).toBeHidden();
  await expect(expandIcon).toBeVisible();
  await expect(expand).toHaveAccessibleName('Expand sidebar');
  await expand.click();
  await expect(homeLink).toBeVisible();
  await page.reload();
  await expect(sidebar.getByRole('button', {name: 'Collapse sidebar'})).toBeVisible();
});

test('collapsed, the sidebar names its items beside them, over everything in the card, the Transactions totals included', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.addInitScript(() => localStorage.setItem('wisp-sidebar-collapsed', 'true'));
  await mockPages(page);
  await page.goto('/transactions');
  const sidebar = page.getByTestId('app-sidebar');
  const footer = sidebar.locator('[data-sidebar="footer"]');
  await expect(sidebar.getByRole('button', {name: 'Expand sidebar'})).toBeVisible();
  const totals = page.getByTestId('transactions-totals-footer');
  await expect(totals).toBeVisible();
  for (const [control, name] of [
    [footer.getByRole('link', {name: 'Settings'}), 'Settings'],
    [sidebar.getByRole('button', {name: 'Add data'}), 'Add data'],
  ] as const) {
    await control.hover();
    const tip = page.locator('[data-radix-popper-content-wrapper]').filter({hasText: name});
    await expect(tip).toBeVisible();
    expect(await topmost(tip), name).toBe(true);
    await page.keyboard.press('Escape');
    await expect(tip).toBeHidden();
    await page.mouse.move(700, 400);
  }
});

test("with a mouse, another page opens at its top and Back returns the content card to a scrolled list's place", async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await mockPages(page);
  await page.goto('/transactions');
  const viewport = page.locator('[data-page-scroller]');
  const totals = page.getByTestId('transactions-totals-footer');
  await expect(totals).toBeVisible();
  await viewport.hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(300);
  await page.getByTestId('app-sidebar').getByRole('link', {name: 'Accounts'}).click();
  await expect(page.getByRole('heading', {level: 1})).toHaveText('Accounts');
  expect(await viewport.evaluate((element) => element.scrollTop)).toBe(0);
  await page.goBack();
  await expect(totals).toBeVisible();
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(300);
});

test("with a mouse, the content card's bar stays clear of the Transactions bars pinned over it", async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await mockPages(page);
  await page.goto('/transactions');
  const viewport = page.locator('[data-page-scroller]');
  const totals = page.getByTestId('transactions-totals-footer');
  await expect(totals).toBeVisible();
  // The track stops where the pinned totals start.
  await expect
    .poll(async () => {
      const [track, bar] = await Promise.all([boxOf(cardScrollbar(page)), boxOf(totals)]);
      return Math.abs(track.y + track.height - bar.y) <= 0.5;
    })
    .toBe(true);
  // On a window too short for the totals to stay pinned they scroll with the list, and the track runs to the card's end.
  const trackEnd = async () => {
    const [track, shown] = await Promise.all([boxOf(cardScrollbar(page)), boxOf(viewport)]);
    return Math.round(shown.y + shown.height - (track.y + track.height));
  };
  await page.setViewportSize({width: 1440, height: 440});
  await expect.poll(trackEnd).toBe(0);
  await viewport.evaluate((element) => element.scrollTo({top: element.scrollHeight}));
  await expect
    .poll(async () => {
      const [bar, shown] = await Promise.all([boxOf(totals), boxOf(viewport)]);
      return Math.round(shown.y + shown.height - (bar.y + bar.height));
    })
    .toBe(24);
  // Once the toolbar is pinned at the card's top, the bar still shows above it, along the toolbar too, as does its thumb.
  await page.setViewportSize({width: 1024, height: 600});
  await viewport.hover();
  await page.mouse.wheel(0, 120);
  const toolbar = page.getByTestId('transactions-toolbar');
  await expect(toolbar).toHaveAttribute('data-stuck', 'true');
  const pinned = await boxOf(toolbar);
  expect(
    await cardScrollbar(page).evaluate(
      (bar, y) => {
        const thumb = bar.firstElementChild!.getBoundingClientRect();
        const x = thumb.x + thumb.width / 2;
        const at = (top: number, within: Element) => {
          const hit = document.elementFromPoint(x, top);
          return !!hit && within.contains(hit);
        };
        return {
          alongToolbar: at(y, bar),
          thumb: at(thumb.y + thumb.height / 2, bar.firstElementChild!),
        };
      },
      pinned.y + pinned.height / 2,
    ),
  ).toEqual({alongToolbar: true, thumb: true});
});

/** Where each sidebar item's icon starts across: the pages and Settings. */
/** Where each sidebar control below the logo sits: its icon's place, and its own top and height. */
const sidebarControls = (sidebar: Locator) =>
  sidebar.locator('[data-sidebar="action"], [data-sidebar="menu-button"]').evaluateAll((controls) =>
    controls.map((control) => {
      const icon = control.querySelector('svg')?.getBoundingClientRect();
      const box = control.getBoundingClientRect();
      return {iconX: icon?.x, iconY: icon?.y, y: box.y, height: box.height};
    }),
  );

/** The ScrollArea bar of the content card's viewport. */
const cardScrollbar = (page: Page) =>
  page.locator('[data-sidebar="inset"] > div > [data-orientation="vertical"]');

/**
 * Whether the element shows above everything else at its centre and its far end: a tooltip beside a collapsed item
 * reaches over the card only with its far end.
 */
const topmost = (locator: Locator) =>
  locator.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const y = box.y + box.height / 2;
    return [box.x + box.width / 2, box.right - 4].every((x) => {
      const hit = document.elementFromPoint(x, y);
      return !!hit && element.contains(hit);
    });
  });

/** Records the names of the tab bar's animations as they start, from the page's first paint. */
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

/** The tab bar's animations that have started since the page opened, each with when it ends (delay plus duration). */
const tabMotion = (page: Page) =>
  page.evaluate(() => (window as unknown as {tabMotion: TabMotion[]}).tabMotion);

/** How a tab shows whether it is the open page: its label's weight and colour, and the pill behind its icon. */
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

test.describe('on a tablet', () => {
  test.use({viewport: {width: 1024, height: 560}, hasTouch: true, isMobile: true});

  test("the content card scrolls natively, with the touch screen's own bar", async ({page}) => {
    await mockPages(page);
    await page.goto('/');
    await expect(page.getByTestId('app-sidebar')).toBeVisible();
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const viewport = page.locator('[data-page-scroller]');
    expect(await viewport.evaluate((element) => getComputedStyle(element).scrollbarWidth)).toBe(
      'auto',
    );
    await expect(page.locator('[data-orientation="vertical"][style*="--radix"]')).toHaveCount(0);
    await viewport.evaluate((element) => element.scrollBy(0, 300));
    await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);

    // Collapsed, every item is a 44px target for a finger, and the symbol and every control below it keep their
    // places and heights.
    const sidebar = page.getByTestId('app-sidebar');
    const symbol = sidebar.getByRole('link', {name: 'Wisp home'}).locator('svg').first();
    const [symbolOpen, controlsOpen] = await Promise.all([boxOf(symbol), sidebarControls(sidebar)]);
    await sidebar.getByRole('button', {name: 'Collapse sidebar'}).click();
    const expand = sidebar.getByRole('button', {name: 'Expand sidebar'});
    await expect(expand).toBeVisible();
    const targets = [
      expand,
      sidebar.getByRole('button', {name: 'Add data'}),
      ...(await sidebar.locator('[data-sidebar="menu-button"][href]').all()),
    ];
    await expect
      .poll(async () => {
        const boxes = await Promise.all(targets.map(boxOf));
        return boxes.filter((box) => box.width < 44 || box.height < 44).length;
      })
      .toBe(0);
    await expect
      .poll(async () => {
        const box = await boxOf(expand.locator('svg').first());
        return [box.x - symbolOpen.x, box.y - symbolOpen.y].every(
          (change) => Math.abs(change) <= 0.5,
        );
      })
      .toBe(true);
    await expect.poll(() => sidebarControls(sidebar)).toEqual(controlsOpen);
  });
});

/** Where the phone's fixed frame meets: the scroller fills what the title row and the tab bar leave. */
const phoneFrame = async (page: Page) => {
  const [header, scroller, tabBar] = await Promise.all([
    boxOf(page.getByTestId('app-phone-header')),
    boxOf(page.locator('[data-page-scroller]')),
    boxOf(page.getByTestId('app-tab-bar')),
  ]);
  return {
    top: header.y,
    underHeader: scroller.y - (header.y + header.height),
    overTabBar: tabBar.y - (scroller.y + scroller.height),
  };
};

test.describe('on a touch phone', () => {
  test.use({hasTouch: true, isMobile: true});

  test("the phone tabs reach every page, marking the open one, with Settings and Add data in Home's title row", async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockPages(page);
    await recordTabMotion(page);
    await page.goto('/');

    const tabBar = page.getByTestId('app-tab-bar');
    await expect(page.getByTestId('app-sidebar')).toBeHidden();
    const tabs = tabBar.getByRole('link');
    await expect(tabs).toHaveCount(4);
    for (const [index, name] of [
      'Home',
      'Transactions, 3 uncategorized',
      'Insights',
      'Accounts',
    ].entries())
      await expect(tabs.nth(index)).toHaveAccessibleName(name);

    // The open tab has a soft pill behind its icon and a semibold label in the text colour. The tab the app opened on
    // shows it without motion.
    const homeTab = tabBar.getByRole('link', {name: 'Home'});
    const insightsTab = tabBar.getByRole('link', {name: 'Insights'});
    const open = await tabLook(homeTab, 'Home');
    expect(open).toMatchObject({weight: '600', pill: {width: 56, height: 28, centred: true}});
    const other = await tabLook(insightsTab, 'Insights');
    expect(other).toMatchObject({weight: '500', pill: null});
    expect(other.colour).not.toBe(open.colour);
    expect(await tabMotion(page)).toEqual([]);
    // A pressed tab's icon shrinks a little under the finger.
    await homeTab.hover();
    await page.mouse.down();
    await expect
      .poll(() =>
        homeTab.locator('[data-tab-icon]').evaluate((icon) => getComputedStyle(icon).transform),
      )
      .toBe('matrix(0.92, 0, 0, 0.92, 0, 0)');
    await page.mouse.up();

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
      expect(await tabLook(tab, label)).toMatchObject({weight: '600', pill: {centred: true}});
    }
    // A tab the owner moves to acts out its icon while its pill grows, every part done by 0.3s.
    const motion = await tabMotion(page);
    expect(motion.map(({name}) => name)).toEqual(
      expect.arrayContaining([
        'tab-pill-grow',
        'tab-line-print',
        'tab-bar-grow',
        'tab-column-rise',
        'tab-house-land',
      ]),
    );
    expect(motion.filter(({end}) => end >= 300)).toEqual([]);

    const header = page.getByTestId('app-phone-header');
    await header.getByRole('button', {name: 'Add data'}).click();
    const sheet = page.getByTestId('add-data-sheet');
    await expect(sheet.getByRole('heading', {name: 'Connect a bank'})).toBeVisible();
    await expect(page).toHaveURL(HOME);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    await header.getByRole('link', {name: 'Settings'}).click();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(tabBar.locator('[aria-current="page"]')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });

  test("a phone page scrolls between its title row and the tab bar, opens at its top, and Back returns to a scrolled list's place", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockPages(page);
    await page.goto('/transactions');
    const header = page.getByTestId('app-phone-header');
    const title = header.getByRole('heading', {name: 'Transactions', level: 1});
    const totals = page.getByTestId('transactions-totals-footer');
    const tabBar = page.getByTestId('app-tab-bar');
    const scroller = page.locator('[data-page-scroller]');
    const scrollTop = () => scroller.evaluate((element) => element.scrollTop);
    await expect(page.getByTestId('ledger-day-label').first()).toBeVisible();
    await expect(totals).toBeVisible();
    const [titleAtTop, totalsAtTop] = [await boxOf(title), await boxOf(totals)];
    const hairline = () =>
      header.evaluate((element) => getComputedStyle(element).borderBottomColor);
    expect(await hairline()).toBe('rgba(0, 0, 0, 0)');
    // The totals take the room between the list and the tab bar.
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

    await tabBar.getByRole('link', {name: 'Accounts'}).click();
    await expect(page.getByRole('heading', {level: 1})).toHaveText('Accounts');
    expect(await scrollTop()).toBe(0);
    expect(await phoneFrame(page)).toEqual({top: 0, underHeader: 0, overTabBar: 0});
    await header.getByRole('button', {name: 'Add data'}).click();
    await expect(page.getByTestId('add-data-sheet')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('add-data-sheet')).toBeHidden();
    await page.goBack();
    await expect(totals).toBeVisible();
    await expect.poll(scrollTop).toBe(300);
    await tabBar.getByRole('link', {name: /^Transactions/}).click();
    await expect.poll(scrollTop).toBe(0);

    // Offline, the full title row has room for the icon alone, after its buttons.
    await context.setOffline(true);
    const offline = header.getByRole('status').filter({hasText: /^Offline/});
    await expect(offline).toBeVisible();
    const [icon, more] = [
      await boxOf(offline),
      await boxOf(header.getByRole('button', {name: 'More'})),
    ];
    expect(icon.width).toBeLessThan(20);
    expect(icon.x).toBeGreaterThanOrEqual(more.x + more.width);
    expect((await boxOf(title)).x).toBeCloseTo(titleAtTop.x, 1);
    await context.setOffline(false);

    // Held sideways there is no height to spare, so the totals scroll with the list.
    await page.setViewportSize({width: 667, height: 375});
    await expect.poll(() => phoneFrame(page)).toEqual({top: 0, underHeader: 0, overTabBar: 0});
    await expect(totals).not.toBeInViewport();
    await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await expect(totals).toBeInViewport({ratio: 1});

    // Turned from upright to sideways past the tab bar, the search being typed keeps its text and focus.
    await page.setViewportSize({width: 390, height: 844});
    await page.getByRole('button', {name: 'Search', exact: true}).click();
    const search = page.getByRole('searchbox', {name: 'Search transactions'});
    await expect(search).toBeFocused();
    // Held still, so the text is still inside the pause before it applies when the phone turns.
    await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1000));
    await search.pressSequentially('rai');
    await page.setViewportSize({width: 844, height: 390});
    await expect(tabBar).toBeHidden();
    await expect(header).toBeHidden();
    await expect(search).toHaveValue('rai');
    await expect(search).toBeFocused();
    await page.clock.resume();

    // Help brings its own header, so the frame keeps no bar over it.
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/help');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await expect(header).toBeHidden();
    expect((await boxOf(scroller)).y).toBe(0);
  });
});

test.describe('on a touch screen that widens past the tab bar', () => {
  test.use({hasTouch: true, isMobile: true});

  test('the tab bar shown again marks the open tab without an arrival, after one played or a move in the sidebar', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockPages(page);
    await recordTabMotion(page);
    await page.goto('/');
    const tabBar = page.getByTestId('app-tab-bar');
    await tabBar.getByRole('link', {name: 'Insights'}).click();
    await expect(page).toHaveURL(/\/insights(?:\?|$)/);
    await expect.poll(async () => (await tabMotion(page)).length).toBeGreaterThan(0);
    await animationsSettled(tabBar);
    await page.evaluate(() => {
      (window as unknown as {tabMotion: TabMotion[]}).tabMotion.length = 0;
    });
    await page.setViewportSize({width: 1024, height: 844});
    await expect(tabBar).toBeHidden();
    await page
      .getByTestId('app-sidebar')
      .getByRole('navigation', {name: 'Primary'})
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

test('with reduced motion, a phone tab marks the open page without moving', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await mockPages(page);
  await recordTabMotion(page);
  await page.goto('/');
  const insights = page.getByTestId('app-tab-bar').getByRole('link', {name: 'Insights'});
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

async function openDarkPhoneHome(page: Page) {
  await page.setViewportSize({width: 390, height: 844});
  await storeTheme(page, 'dark');
  await mockPages(page);
  await page.goto('/');
  await expectTheme(page, 'dark');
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
    expect(await phoneFrame(page)).toEqual({top: 0, underHeader: 0, overTabBar: 0});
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
});

test("a phone's status bar takes the colour of the page under it, signed in and signed out, in either scheme", async ({
  page,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await mockPages(page);
  await page.goto('/');
  await expect(page.getByTestId('app-tab-bar')).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-restricted-syntax -- the status bar follows the system scheme, which this test sets.
    await page.emulateMedia({colorScheme});
    await page.reload();
    await expect(page.getByTestId('app-tab-bar')).toBeVisible();
    const {status, shown} = await statusBar(page);
    expect(status, colorScheme).toBe(shown);
  }
  const signedIn = await statusBar(page);
  await mockJson(page, '**/accounts/me', {message: 'Unauthorized'}, 401);
  await page.goto('/login');
  await expect(page.getByTestId('app-tab-bar')).toHaveCount(0);
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-restricted-syntax -- the status bar follows the system scheme, which this test sets.
    await page.emulateMedia({colorScheme});
    await page.reload();
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    const {status, shown} = await statusBar(page);
    expect(status, colorScheme).toBe(shown);
  }
  // Signed out the page has the app's background, not the content card's colour.
  expect((await statusBar(page)).status).not.toBe(signedIn.status);
});

/** The theme colour a browser picks (the first tag whose media matches) and the page's own colour, both as rgb(). */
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

  await page.goto('/transactions?merchants=open');
  await expect(page).toHaveURL(/\/insights$/);
  await expect(page.getByRole('heading', {name: 'Insights', level: 1})).toBeVisible();
  const series = 'a'.repeat(32);
  await page.goto(`/?recurring=open&series=${series}`);
  await expect(page).toHaveURL(`/recurring?series=${series}`);
});
