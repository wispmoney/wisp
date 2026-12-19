import type {Locator, Page} from '@playwright/test';

import {HOME_USER_AUTH_FILE} from '../../constants/auth.constants';
import {SEEDED_TRANSACTION_YEAR_NOW} from '../../constants/seed.constants';
import {HOME_REVIEW_COUNTS, mockSyntheticHome} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {HomePage} from '../../pages/home.page';
import {mockEmptyRecurringLists, mockJson} from '../../utils/api-mocks';
import {addDataButton} from '../../utils/bank-picker';
import {
  animationsSettled,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  layoutShifts,
  pageColumn,
  pageScroller,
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
const pages = [
  {
    label: 'Transactions',
    url: /\/transactions(?:\?|$)/,
    heading: 'Transactions',
    title: 'Transactions · Wisp',
  },
  {label: 'Trends', url: /\/trends(?:\?|$)/, heading: 'Trends', title: 'Trends · Wisp'},
  {label: 'Upcoming', url: /\/upcoming(?:\?|$)/, heading: 'Upcoming', title: 'Upcoming · Wisp'},
  {label: 'Accounts', url: /\/accounts(?:\?|$)/, heading: 'Accounts', title: 'Accounts · Wisp'},
  {label: 'Home', url: HOME, heading: null, title: 'Wisp'},
];

const primary = (page: Page) => page.getByRole('navigation', {name: 'Primary'});
const navItem = (page: Page, label: string) =>
  primary(page).getByRole('link', {name: new RegExp(`^${label}`)});

async function expectNames(links: Locator, names: string[]) {
  await expect(links).toHaveCount(names.length);
  for (const [index, name] of names.entries())
    await expect(links.nth(index)).toHaveAccessibleName(name);
}

const columnState = (page: Page) =>
  pageColumn(page).evaluate((column) => {
    const {x, y, width, height} = column.getBoundingClientRect();
    const viewport = column.querySelector('[data-page-scroller]')!;
    return {
      box: {x, y, width, height},
      scrolls: viewport.scrollHeight > viewport.clientHeight,
      windowScrolls: document.documentElement.scrollHeight > window.innerHeight,
    };
  });

const itemLook = (item: Locator) =>
  item.evaluate((link) => {
    const style = getComputedStyle(link);
    const line = getComputedStyle(link, '::before');
    const icon = link.querySelector('svg')!;
    return {
      size: style.fontSize,
      weight: style.fontWeight,
      colour: style.color,
      fill: style.backgroundColor,
      height: link.getBoundingClientRect().height,
      underline:
        line.content === 'none' ? null : {height: line.height, colour: line.backgroundColor},
      icon: icon.getBoundingClientRect().width,
      stroke: getComputedStyle(icon).strokeWidth,
    };
  });

test('the top bar reaches every page under its own tab title, marking the open one, and opens Settings', async ({
  page,
  context,
}) => {
  // Low enough that Home, two columns of rows, is longer than the window.
  await page.setViewportSize({width: 1440, height: 560});
  await mockPages(page);
  await page.goto('/');

  const top = page.getByTestId('app-top-bar');
  const nav = primary(page);
  expect(await boxOf(top)).toEqual({x: 0, y: 0, width: 1440, height: 62});
  expect(await top.evaluate((bar) => getComputedStyle(bar).borderBottomWidth)).toBe('1px');
  const wordmark = await boxOf(page.getByTestId('wordmark').locator('img').filter({visible: true}));
  expect({x: wordmark.x, height: wordmark.height}).toEqual({x: 72, height: 35});
  await expectNames(nav.getByRole('link'), [
    'Home',
    'Transactions, 3 uncategorized',
    'Trends',
    'Upcoming',
    'Accounts',
  ]);
  const profile = top.getByTestId('profile-button');
  await expect(profile).toHaveAccessibleName('Settings');
  expect(await boxOf(profile)).toMatchObject({x: 1440 - 72 - 34, width: 34, height: 34});

  const [action, soft] = [await themeColour(page, 'action'), await themeColour(page, 'ink-soft')];
  const home = await itemLook(navItem(page, 'Home'));
  expect(home).toMatchObject({
    size: '14.56px',
    weight: '530',
    colour: action,
    height: 61,
    underline: {height: '2px', colour: action},
    icon: 17,
    stroke: '2.2px',
  });
  expect(await itemLook(navItem(page, 'Trends'))).toMatchObject({
    colour: soft,
    underline: null,
    stroke: '1.85px',
  });
  await navItem(page, 'Trends').hover();
  await expect.poll(async () => (await itemLook(navItem(page, 'Trends'))).colour).toBe(action);

  await expectLoaded(page);
  expect(await columnState(page)).toMatchObject({
    box: {x: 0, y: 62, width: 1440, height: 560 - 62},
    scrolls: true,
    windowScrolls: false,
  });
  const viewport = pageScroller(page);
  expect(await viewport.evaluate((element) => getComputedStyle(element).scrollbarWidth)).toBe(
    'none',
  );
  const bar = columnScrollbar(page);
  await expect(bar).toBeVisible();
  // Its thumb rests 6px wide in its own colour against the bar's edge; while the 10px bar is hovered or the thumb
  // dragged, it widens inward to fill the bar and darkens to the colour of operable controls.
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

  for (const {label, url, heading, title} of pages) {
    const link = navItem(page, label);
    await link.click();
    await expect(page).toHaveURL(url);
    await expect(page).toHaveTitle(title);
    await expect(link).toHaveAttribute('aria-current', 'page');
    await expect(nav.locator('[aria-current="page"]')).toHaveCount(1);
    if (heading) await expect(page.getByRole('heading', {level: 1})).toHaveText(heading);
  }

  await navItem(page, 'Upcoming').click();
  await page.getByTestId('wordmark').focus();
  await page.keyboard.press('Tab');
  await expect(navItem(page, 'Home')).toBeFocused();
  await page.keyboard.press('Tab');
  await page.keyboard.press('Tab');
  await expect(navItem(page, 'Trends')).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(/\/trends(?:\?|$)/);
  await expect(navItem(page, 'Trends')).toHaveAttribute('aria-current', 'page');

  await profile.click();
  await expect(page).toHaveURL(/\/settings\/profile$/);
  await expect(page).toHaveTitle('Settings · Wisp');
  await expect(settingsDialog(page)).toBeVisible();
  await expect(profile).toHaveAttribute('aria-current', 'page');
  await expect(profile).toHaveCSS('background-color', action);
  expect(
    await profile.locator('span').evaluate((mark) => {
      const box = mark.getBoundingClientRect();
      return {
        height: box.height,
        colour: getComputedStyle(mark).backgroundColor,
        bottom: box.bottom,
      };
    }),
  ).toEqual({height: 2, colour: action, bottom: 62});
  await expect(nav.locator('[aria-current="page"]')).toHaveCount(0);
  await settingsDialog(page).getByRole('button', {name: 'Close Settings'}).click();
  await expect(page).toHaveURL(/\/trends(?:\?|$)/);
  await expect(profile).not.toHaveAttribute('aria-current');
  await expect(profile).not.toHaveCSS('background-color', action);

  await page.getByTestId('wordmark').click();
  await expect(page).toHaveURL(HOME);
  await addDataButton(page).click();
  const sheet = page.getByTestId('add-data-sheet');
  await expect(sheet.getByRole('heading', {name: 'Connect a bank'})).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await profile.click();
  await expect(settingsDialog(page)).toBeVisible();
  await expect(page.getByTestId('wordmark')).not.toHaveAttribute('aria-current');
  await page.keyboard.press('Escape');
  await expect(settingsDialog(page)).toBeHidden();

  await page.setViewportSize({width: 1440, height: 900});
  await expect.poll(async () => (await boxOf(top)).height).toBe(75);
  const tall = await boxOf(page.getByTestId('wordmark'));
  expect((await boxOf(navItem(page, 'Home'))).x - (tall.x + tall.width)).toBeCloseTo(14 + 43.2, 0);
  await page.setViewportSize({width: 1100, height: 900});
  await expect(navItem(page, 'Home').locator('svg')).toBeHidden();
  const [first, second] = await Promise.all([
    boxOf(navItem(page, 'Home')),
    boxOf(navItem(page, 'Transactions')),
  ]);
  expect(second.x - (first.x + first.width)).toBeCloseTo(23.1, 0);
  const label = await boxOf(navItem(page, 'Home').getByText('Home', {exact: true}));
  expect({x: label.x, width: label.width}).toEqual({x: first.x, width: first.width});
  await page.setViewportSize({width: 1440, height: 560});

  await context.setOffline(true);
  await expect(top.getByRole('status').filter({hasText: /^Offline/})).toBeVisible();
  await context.setOffline(false);
});

test("with a mouse, another page opens at its top and Back returns the page column to a scrolled list's place", async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await mockPages(page);
  await page.goto('/transactions');
  const viewport = pageScroller(page);
  const totals = page.getByTestId('transactions-totals-footer');
  await expect(totals).toBeVisible();
  await viewport.hover();
  await page.mouse.wheel(0, 300);
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(300);
  await navItem(page, 'Accounts').click();
  await expect(page.getByRole('heading', {level: 1})).toHaveText('Accounts');
  expect(await viewport.evaluate((element) => element.scrollTop)).toBe(0);
  await page.goBack();
  await expect(totals).toBeVisible();
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(300);
});

test('crossing 1000px either way swaps the top bar and the dock and keeps the open page and its scroll place', async ({
  page,
}) => {
  await page.setViewportSize({width: 1280, height: 800});
  await mockPages(page);
  await page.goto('/transactions');
  const viewport = pageScroller(page);
  await expect(page.getByTestId('transactions-totals-footer')).toBeVisible();
  await viewport.evaluate((element) => {
    element.scrollTo({top: 300});
    element.dataset.kept = 'yes';
  });
  const nav = primary(page);
  const kept = () =>
    viewport.evaluate((element) => ({kept: element.dataset.kept, top: element.scrollTop}));

  for (const width of [999, 1000, 999]) {
    await page.setViewportSize({width, height: 800});
    await expect(page).toHaveURL(/\/transactions(?:\?|$)/);
    expect(await kept()).toEqual({kept: 'yes', top: 300});
    await expect(navItem(page, 'Transactions')).toHaveAttribute('aria-current', 'page');
    const position = await nav.evaluate((element) => getComputedStyle(element).position);
    if (width < 1000) {
      expect(position).toBe('fixed');
      await expect(page.getByTestId('wordmark')).toBeHidden();
      await expect(navItem(page, 'Accounts')).toBeHidden();
    } else {
      expect(position).toBe('static');
      await expect(page.getByTestId('wordmark')).toBeVisible();
      await expect(navItem(page, 'Accounts')).toBeVisible();
    }
    await expectNoHorizontalOverflow(page);
  }
});

const columnScrollbar = (page: Page) => page.locator('main > div > [data-orientation="vertical"]');

test("with a mouse, the page column's bar stays clear of the Transactions bars pinned over it", async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await mockPages(page);
  await page.goto('/transactions');
  const viewport = pageScroller(page);
  const totals = page.getByTestId('transactions-totals-footer');
  await expect(totals).toBeVisible();
  // The track stops where the pinned totals start.
  await expect
    .poll(async () => {
      const [track, bar] = await Promise.all([boxOf(columnScrollbar(page)), boxOf(totals)]);
      return Math.abs(track.y + track.height - bar.y) <= 0.5;
    })
    .toBe(true);
  const trackEnd = async () => {
    const [track, shown] = await Promise.all([boxOf(columnScrollbar(page)), boxOf(viewport)]);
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
  await page.setViewportSize({width: 1024, height: 600});
  await viewport.hover();
  await page.mouse.wheel(0, 120);
  const toolbar = page.getByTestId('transactions-toolbar');
  await expect(toolbar).toHaveAttribute('data-stuck', 'true');
  const pinned = await boxOf(toolbar);
  expect(
    await columnScrollbar(page).evaluate(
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

const dockPlace = (page: Page) =>
  primary(page).evaluate((dock) => {
    const box = dock.getBoundingClientRect();
    const column = document.querySelector('main')!;
    const end =
      column.getBoundingClientRect().bottom - parseFloat(getComputedStyle(column).paddingBottom);
    return {
      x: box.x,
      width: box.width,
      height: box.height,
      below: window.innerHeight - box.bottom,
      aboveDock: box.y - end,
    };
  });

for (const {width, side, below} of [
  {width: 320, side: 11, below: 8},
  {width: 390, side: 16, below: 12},
  {width: 430, side: 16, below: 12},
  {width: 834, side: (834 - 440) / 2, below: 12},
  {width: 999, side: (999 - 440) / 2, below: 12},
]) {
  test(`the dock floats ${below}px over the bottom at ${width}px, ${side}px from each side, and the page ends above it`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 800});
    await mockPages(page);
    await page.goto('/upcoming');
    await expect(page.getByRole('heading', {name: 'Upcoming', level: 1})).toBeVisible();
    expect(await dockPlace(page)).toEqual({
      x: side,
      width: width - 2 * side,
      height: 58,
      below,
      aboveDock: below,
    });
    await expectNoHorizontalOverflow(page);
  });
}

test.describe('on a touch phone', () => {
  test.use({hasTouch: true, isMobile: true});

  test("the dock reaches every page, marking the open one, with Settings, Add data and Accounts in Home's title row and Accounts also behind its balance", async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockPages(page);
    await page.goto('/');

    const dock = primary(page);
    await expect(
      page.getByTestId('app-top-bar').getByRole('link', {name: 'Settings'}),
    ).toBeHidden();
    const items = dock.getByRole('link').filter({visible: true});
    await expectNames(items, ['Home', 'Transactions, 3 uncategorized', 'Trends', 'Upcoming']);
    expect(
      (await Promise.all((await items.all()).map(boxOf))).map((box) => Math.round(box.width)),
    ).toEqual([81, 99, 81, 87]);

    const [action, quiet] = [
      await themeColour(page, 'action'),
      await themeColour(page, 'ink-quiet'),
    ];
    const home = await itemLook(navItem(page, 'Home'));
    expect(home).toMatchObject({
      size: '11.52px',
      weight: '640',
      colour: action,
      height: 48,
      icon: 24,
      stroke: '2px',
    });
    expect(home.fill).toBe(await themeColour(page, 'tab-current'));
    expect(await itemLook(navItem(page, 'Trends'))).toMatchObject({
      weight: '530',
      colour: quiet,
      fill: 'rgba(0, 0, 0, 0)',
      stroke: '1.85px',
    });

    for (const {label, url} of [
      {label: 'Transactions', url: /\/transactions(?:\?|$)/},
      {label: 'Trends', url: /\/trends(?:\?|$)/},
      {label: 'Upcoming', url: /\/upcoming(?:\?|$)/},
      {label: 'Home', url: HOME},
    ]) {
      const item = navItem(page, label);
      await item.tap();
      await expect(page).toHaveURL(url);
      await expect(item).toHaveAttribute('aria-current', 'page');
      await expect(dock.locator('[aria-current="page"]')).toHaveCount(1);
    }

    const header = page.getByTestId('app-phone-header');
    for (const accounts of [
      new HomePage(page).balance,
      header.getByRole('link', {name: 'Accounts', exact: true}),
    ]) {
      await accounts.tap();
      await expect(page).toHaveURL(/\/accounts(?:\?|$)/);
      await expect(dock.locator('[aria-current="page"]').filter({visible: true})).toHaveText(
        'Home',
      );
      await page.goBack();
      await expect(page).toHaveURL(HOME);
    }

    await header.getByRole('button', {name: 'Add data'}).tap();
    const sheet = page.getByTestId('add-data-sheet');
    await expect(sheet.getByRole('heading', {name: 'Connect a bank'})).toBeVisible();
    await expect(page).toHaveURL(HOME);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();
    const profile = header.getByRole('link', {name: 'Settings'});
    expect(await boxOf(profile)).toMatchObject({width: 44, height: 44});
    await profile.tap();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(dock.locator('[aria-current="page"]')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });

  test('the dock steps aside while a text field has the keyboard', async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockPages(page);
    await page.goto('/transactions');
    const dock = primary(page);
    await expect(dock).toBeVisible();
    await page.getByRole('button', {name: 'Search', exact: true}).tap();
    const search = page.getByTestId('bank-transactions-search');
    await expect(search).toBeFocused();
    await expect(dock).toBeHidden();
    await search.blur();
    await expect(dock).toBeVisible();
  });

  test("a phone page scrolls between its title row and the dock, opens at its top, and Back returns to a scrolled list's place", async ({
    page,
    context,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockPages(page);
    await page.goto('/transactions');
    const header = page.getByTestId('app-phone-header');
    const title = header.getByRole('heading', {name: 'Transactions', level: 1});
    const totals = page.getByTestId('transactions-totals-footer');
    const dock = primary(page);
    const scroller = pageScroller(page);
    const scrollTop = () => scroller.evaluate((element) => element.scrollTop);
    await expect(page.getByTestId('ledger-day-label').first()).toBeVisible();
    await expect(totals).toBeVisible();
    const [titleAtTop, totalsAtTop] = [await boxOf(title), await boxOf(totals)];
    const hairline = () =>
      header.evaluate((element) => getComputedStyle(element).borderBottomColor);
    expect(await hairline()).toBe('rgba(0, 0, 0, 0)');
    expect(await phoneFrame(page)).toEqual({
      top: 0,
      underHeader: 0,
      overDock: totalsAtTop.height,
    });

    await scroller.evaluate((element) => element.scrollTo(0, 300));
    await expect.poll(scrollTop).toBe(300);
    expect(layoutShifts(titleAtTop, await boxOf(title))).toEqual([]);
    expect(layoutShifts(totalsAtTop, await boxOf(totals))).toEqual([]);
    await expect.poll(hairline).toBe(await themeColour(page, 'border'));
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
    ).toBe(0);

    await navItem(page, 'Upcoming').tap();
    await expect(page.getByRole('heading', {level: 1})).toHaveText('Upcoming');
    expect(await scrollTop()).toBe(0);
    expect(await phoneFrame(page)).toEqual({top: 0, underHeader: 0, overDock: 0});
    await page.goBack();
    await expect(totals).toBeVisible();
    await expect.poll(scrollTop).toBe(300);
    await navItem(page, 'Transactions').tap();
    await expect.poll(scrollTop).toBe(0);
    await expect(dock).toBeVisible();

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
    const corner = ({x, y}: {x: number; y: number}) => ({x, y});
    expect(layoutShifts(corner(titleAtTop), corner(await boxOf(title)))).toEqual([]);
    await context.setOffline(false);

    // Held sideways there is no height to spare, so the totals scroll with the list.
    await page.setViewportSize({width: 667, height: 375});
    await expect.poll(() => phoneFrame(page)).toEqual({top: 0, underHeader: 0, overDock: 0});
    await expect(totals).not.toBeInViewport();
    await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await expect(totals).toBeInViewport({ratio: 1});
  });

  test('on a phone, Help shows its own header alone, and the offline label above it while Wisp is offline', async ({
    page,
    context,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockPages(page);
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

for (const {width, text} of [
  {width: 320, text: '150%'},
  {width: 390, text: '150%'},
  {width: 1000, text: '150%'},
  {width: 1440, text: '150%'},
]) {
  test(`with ${text} text at ${width}px the navigation keeps every label inside its item and nothing scrolls sideways`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 800});
    await mockPages(page);
    for (const [path, heading] of [
      ['/', /^Good (morning|afternoon|evening), /],
      ['/transactions', 'Transactions'],
      ['/trends', 'Trends'],
      ['/upcoming', 'Upcoming'],
      ['/accounts', 'Accounts'],
    ] as const) {
      await page.goto(path);
      await expect(page.getByRole('heading', {level: 1, name: heading})).toBeVisible();
      await expectLoaded(page);
      await page.evaluate((size) => (document.documentElement.style.fontSize = size), text);
      await expect(primary(page)).toBeVisible();
      await expectNoHorizontalOverflow(page);
      const clipped = await primary(page)
        .getByRole('link')
        .filter({visible: true})
        .evaluateAll((links) =>
          links
            .filter((link) => {
              const box = link.getBoundingClientRect();
              return [...link.querySelectorAll('span:not(.sr-only)')].some((span) => {
                const inner = span.getBoundingClientRect();
                return (
                  inner.width > 0 && (inner.left < box.left - 0.5 || inner.right > box.right + 0.5)
                );
              });
            })
            .map((link) => link.textContent),
        );
      expect(clipped, path).toEqual([]);
    }
  });
}

test.describe('at 200% zoom', () => {
  test.use({deviceScaleFactor: 2});

  for (const {width, height} of [
    {width: 720, height: 450},
    {width: 640, height: 400},
    {width: 500, height: 450},
  ]) {
    test(`at 200% zoom of a ${width * 2}px window nothing scrolls sideways and the dock fits`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height});
      await mockPages(page);
      for (const [path, heading] of [
        ['/', /^Good (morning|afternoon|evening), /],
        ['/transactions', 'Transactions'],
        ['/trends', 'Trends'],
        ['/upcoming', 'Upcoming'],
        ['/accounts', 'Accounts'],
      ] as const) {
        await page.goto(path);
        await expect(page.getByRole('heading', {level: 1, name: heading})).toBeVisible();
        await expectLoaded(page);
        await expectNoHorizontalOverflow(page);
        expect((await dockPlace(page)).x).toBeGreaterThanOrEqual(16);
      }
    });
  }
});

test.describe('the seeded owner', () => {
  test.use({storageState: HOME_USER_AUTH_FILE});

  for (const width of [390, 1280]) {
    test(`reaches every screen from the navigation at ${width}px and comes back`, async ({
      page,
    }) => {
      await page.clock.install({time: SEEDED_TRANSACTION_YEAR_NOW});
      await page.clock.resume();
      await page.setViewportSize({width, height: 844});
      await page.goto('/');
      const home = new HomePage(page);
      await expect(home.title).toBeVisible();
      const wide = width >= 1000;
      const header = page.getByTestId(wide ? 'app-top-bar' : 'app-phone-header');
      type Detail = {opens: Locator; url: RegExp; shows: Locator; leave: () => Promise<void>};
      const ways: [string, Locator, RegExp, string, Detail?][] = [
        ['Transactions', navItem(page, 'Transactions'), /\/transactions/, 'Transactions'],
        [
          'Trends',
          navItem(page, 'Trends'),
          /\/trends/,
          'Trends',
          {
            opens: page
              .getByRole('region', {name: 'By category'})
              .getByRole('listitem')
              .getByRole('link')
              .first(),
            url: /\/trends\/categories\//,
            shows: page.getByRole('heading', {level: 1}).filter({hasNotText: /^Trends$/}),
            leave: () => page.goBack().then(() => undefined),
          },
        ],
        ['Upcoming', navItem(page, 'Upcoming'), /\/upcoming/, 'Upcoming'],
        [
          'Accounts',
          wide ? navItem(page, 'Accounts') : header.getByRole('link', {name: /^Accounts/}),
          /\/accounts/,
          'Accounts',
          {
            opens: page.getByRole('main').getByRole('button', {name: /^Current account/}),
            url: /\/accounts\?accountId=/,
            shows: page.getByTestId('account-panel'),
            leave: () => page.keyboard.press('Escape'),
          },
        ],
      ];
      for (const [name, way, url, heading, detail] of ways) {
        await way.click();
        await expect(page, name).toHaveURL(url);
        await expect(page.getByRole('heading', {level: 1, name: heading})).toBeVisible();
        await expectLoaded(page);
        await expectNoHorizontalOverflow(page);
        if (detail) {
          await detail.opens.click();
          await expect(page, `${name} detail`).toHaveURL(detail.url);
          await expect(detail.shows).toBeVisible();
          await animationsSettled(detail.shows);
          await expectLoaded(page);
          await expectNoHorizontalOverflow(page);
          await detail.leave();
          await expect(page).toHaveURL(new RegExp(`${url.source}(?:\\?[^]*)?$`));
          await expect(detail.shows).toBeHidden();
        }
        await page.goBack();
        await expect(page).toHaveURL(HOME);
        await expect(home.title).toBeVisible();
      }
      await home.settingsLink.click();
      await expect(settingsDialog(page)).toBeVisible();
      await page.goBack();
      await expect(settingsDialog(page)).toBeHidden();
      await addDataButton(page).click();
      await expect(page.getByTestId('add-data-sheet')).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('add-data-sheet')).toBeHidden();
    });
  }
});

const phoneFrame = async (page: Page) => {
  const [header, scroller, place] = await Promise.all([
    boxOf(page.getByTestId('app-phone-header')),
    boxOf(pageScroller(page)),
    dockPlace(page),
  ]);
  const dockTop = page.viewportSize()!.height - place.below - place.height;
  return {
    top: header.y,
    underHeader: scroller.y - (header.y + header.height),
    overDock: Math.round(dockTop - place.aboveDock - (scroller.y + scroller.height)),
  };
};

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
  await expect(primary(page)).toBeVisible();
}

test.describe('on an Android phone', () => {
  test.use({userAgent: ANDROID, isMobile: true, hasTouch: true});

  test('upright, the dock floats above the gesture bar and the page ends above the dock', async ({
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

    // The new inset takes a frame or two to settle.
    await expect.poll(() => dockPlace(page)).toMatchObject({below: 12 + inset, aboveDock: 12});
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
  await expect(primary(page)).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-restricted-syntax -- the status bar follows the system scheme, which this test sets.
    await page.emulateMedia({colorScheme});
    await page.reload();
    await expect(primary(page)).toBeVisible();
    const {status, shown} = await statusBar(page);
    expect(status, colorScheme).toBe(shown);
  }
  const signedIn = await statusBar(page);
  await mockJson(page, '**/accounts/me', {message: 'Unauthorized'}, 401);
  await page.goto('/login');
  await expect(primary(page)).toHaveCount(0);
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

test('old Connections and Transactions links open the pages that hold them', async ({page}) => {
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
});
