import type {Locator, Page} from '@playwright/test';
import type {TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {
  addDataPage,
  bulkEditing,
  expect,
  filterPanel,
  home,
  rowParts,
  sidebar,
  test,
  transactionList,
  transactionsMenu,
} from '../../fixtures';
import {addHistory, pinADay} from '../../utils/app-shell';
import {chooseByKeyboard, coveredStops} from '../../utils/keyboard';
import {
  allOf,
  atDoubleText,
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  pageScroller,
  storeTheme,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {pinOnArrival} from '../../utils/placed';

const STATE_LINE = 16;

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

test.use({timezoneId: 'Europe/Amsterdam'});

const HOME = /^https?:\/\/[^/]+\/(?:\?|$)/;

const PAGES = [
  ['/', 'Home'],
  ['/transactions', 'Transactions'],
  ['/trends', 'Trends'],
  ['/upcoming', 'Upcoming'],
  ['/accounts', 'Accounts'],
] as const;

const itemLook = (item: Locator) =>
  item.evaluate((link) => {
    const style = getComputedStyle(link);
    const icon = link.querySelector('svg')!;
    return {
      size: style.fontSize,
      weight: style.fontWeight,
      colour: style.color,
      height: link.getBoundingClientRect().height,
      icon: icon.getBoundingClientRect().width,
      stroke: getComputedStyle(icon).strokeWidth,
    };
  });

const dockPlace = async (page: Page) => {
  const [dock, scroller, room] = await Promise.all([
    boxOf(sidebar(page).navigation),
    boxOf(pageScroller(page)),
    pageScroller(page).evaluate((element) =>
      parseFloat(getComputedStyle(element.firstElementChild!).paddingBottom),
    ),
  ]);
  return {
    x: dock.x,
    width: dock.width,
    height: dock.height,
    below: page.viewportSize()!.height - (dock.y + dock.height),
    aboveDock: dock.y - (scroller.y + scroller.height - room),
  };
};

const phoneFrame = async (page: Page) => {
  const scroller = await boxOf(pageScroller(page));
  return {top: scroller.y, below: page.viewportSize()!.height - (scroller.y + scroller.height)};
};

for (const {width, side, below} of [
  {width: 320, side: 11, below: 8},
  {width: 390, side: 16, below: 12},
  {width: 430, side: 16, below: 12},
  {width: 834, side: (834 - 440) / 2, below: 12},
  {width: 999, side: (999 - 440) / 2, below: 12},
]) {
  test(`the dock floats ${below}px over the bottom at ${width}px, ${side}px from each side, and the page has room to end above it`, async ({
    page,
    freshAccount: _account,
  }) => {
    await page.setViewportSize({width, height: 800});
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

for (const {width, at, text} of [
  {width: 250, at: atUsualText, text: 'usual'},
  {width: 320, at: atLargeText, text: '150%'},
  {width: 390, at: atLargeText, text: '150%'},
  {width: 320, at: atDoubleText, text: '200%'},
  {width: 390, at: atDoubleText, text: '200%'},
  {width: 430, at: atDoubleText, text: '200%'},
])
  test(`at ${text} text on a ${width}px phone, the dock shows each page's whole name, apart from the next`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await addHistory(page, bankData);
    await page.goto('/upcoming');
    await expect(page.getByRole('heading', {name: 'Upcoming', level: 1})).toBeVisible();
    await at(page, async () => {
      const {navigation} = sidebar(page);
      const names = await Promise.all(
        ['Home', 'Transactions', 'Trends', 'Upcoming'].map((name) =>
          navigation.getByText(name, {exact: true}).evaluate((label) => {
            const text = document.createRange();
            text.selectNodeContents(label);
            const {left, right} = text.getBoundingClientRect();
            const isWhole =
              label.scrollWidth <= label.clientWidth + 1 &&
              label.scrollHeight <= label.clientHeight + 1;
            return {left, right, isWhole};
          }),
        ),
      );
      const dock = await boxOf(navigation);
      expect(names.map(({isWhole}) => isWhole)).toEqual([true, true, true, true]);
      expect(names[0].left).toBeGreaterThanOrEqual(dock.x);
      expect(names[3].right).toBeLessThanOrEqual(dock.x + dock.width);
      for (const [index, {left}] of names.slice(1).entries())
        expect(left).toBeGreaterThan(names[index].right + 4);
    });
  });

test.describe('on a touch phone', () => {
  test.use({hasTouch: true, isMobile: true, viewport: {width: 390, height: 844}});

  test('the dock names four pages with the uncategorized count, and sets off the open one, also where the browser forces colours', async ({
    page,
    bankData,
  }) => {
    await addHistory(page, bankData);
    await page.goto('/');

    const {navigation, wordmark, item} = sidebar(page);
    await expect(navigation).toBeVisible();
    await expect(wordmark).toBeHidden();
    const items = navigation.getByRole('link');
    await expect(items).toHaveCount(4);
    for (const [index, name] of [
      'Home',
      'Transactions, 3 uncategorized',
      'Trends',
      'Upcoming',
    ].entries())
      await expect(items.nth(index)).toHaveAccessibleName(name);
    expect(
      (await Promise.all((await allOf(items)).map(boxOf))).map((box) => Math.round(box.width)),
    ).toEqual([81, 99, 81, 87]);

    expect(await itemLook(item('Home'))).toEqual({
      size: '11.52px',
      weight: '640',
      colour: await themeColour(page, 'action'),
      height: 48,
      icon: 24,
      stroke: '2px',
    });
    expect(await itemLook(item('Trends'))).toMatchObject({
      weight: '530',
      colour: await themeColour(page, 'ink-quiet'),
      stroke: '1.85px',
    });

    const highlight = navigation.locator('[data-tab-highlight]');
    await expect(highlight.locator('span')).toHaveCSS(
      'background-color',
      await themeColour(page, 'tab-current'),
    );

    await page.emulateMedia({forcedColors: 'active'});
    await expect(highlight).toBeHidden();
    const ring = (name: string) =>
      item(name).evaluate((link) => {
        const {content, border} = getComputedStyle(link, '::before');
        return content !== 'none' && border;
      });
    expect(await ring('Home')).toBe(`1px solid ${await themeColour(page, 'forced-edge')}`);
    expect(await ring('Trends')).toBe(false);
  });

  for (const {label, url, from} of [
    {label: 'Transactions', url: /\/transactions(?:\?|$)/, from: '/'},
    {label: 'Trends', url: /\/trends(?:\?|$)/, from: '/'},
    {label: 'Upcoming', url: /\/upcoming(?:\?|$)/, from: '/'},
    {label: 'Home', url: HOME, from: '/upcoming'},
  ]) {
    test(`the dock's ${label} opens its page and marks it alone`, async ({page, bankData}) => {
      await addHistory(page, bankData);
      await page.goto(from);
      const {item, current} = sidebar(page);
      await expect(current).toHaveCount(1);
      await expect(item(label)).not.toHaveAttribute('aria-current');
      await item(label).tap();
      await expect(page).toHaveURL(url);
      await expect(item(label)).toHaveAttribute('aria-current', 'page');
      await expect(current).toHaveCount(1);
      await expect(page.getByRole('heading', {level: 1})).toHaveText(label);
    });
  }

  test("Home's balance opens Accounts, which the dock marks as part of Home", async ({
    page,
    bankData,
  }) => {
    await addHistory(page, bankData);
    await page.goto('/');
    await home(page).phoneBalance.tap();
    await expect(page).toHaveURL(/\/accounts(?:\?|$)/);
    await expect(page.getByRole('heading', {level: 1})).toHaveText('Accounts');
    await expect(sidebar(page).current).toHaveAccessibleName('Home');
    await page.goBack();
    await expect(page).toHaveURL(HOME);
  });

  test("Home's title row opens Add data, whose Home leads back to it", async ({page, bankData}) => {
    await addHistory(page, bankData);
    await page.goto('/');
    await page.getByTestId('app-phone-header').getByRole('button', {name: 'Add data'}).tap();
    const sheet = addDataPage(page).root;
    await expect(sheet.getByRole('heading', {name: 'Add data'})).toBeVisible();
    await sheet.getByRole('button', {name: 'Home', exact: true}).tap();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(HOME);
  });

  test("Home's title row opens Settings with no page marked in the dock", async ({
    page,
    bankData,
  }) => {
    await addHistory(page, bankData);
    await page.goto('/');
    const {current, settings} = sidebar(page);
    await expect(current).toHaveAccessibleName('Home');
    await expect(settings).toHaveCount(1);
    expect(await boxOf(settings)).toMatchObject({width: 44, height: 44});
    await settings.tap();
    await expect(page).toHaveURL(/\/settings$/);
    await expect(page.locator('nav [aria-current="page"]')).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
  });

  test('the dock steps aside while a text field has the keyboard', async ({page, bankData}) => {
    await addHistory(page, bankData);
    await page.goto('/transactions');
    const {navigation} = sidebar(page);
    const {search} = transactionList(page);
    await expect(navigation).toBeVisible();
    await search.tap();
    await expect(search).toBeFocused();
    await expect(navigation).toBeHidden();
    await search.blur();
    await expect(navigation).toBeVisible();

    await navigation.getByRole('link', {name: 'Home', exact: true}).tap();
    await expect(home(page).figure).toBeVisible();
    await page.goBack();
    await search.tap();
    await expect(navigation).toBeHidden();
    await page.goForward();
    await expect(home(page).figure).toBeVisible();
    await expect(navigation).toBeVisible();
  });

  async function phoneTransactions(page: Page, bankData: BankData) {
    await addHistory(page, bankData);
    await page.goto('/transactions');
    const scroller = pageScroller(page);
    const {rows} = transactionList(page);
    await expect(rows.first()).toBeVisible();
    return {scroller, rows, scrollTop: () => scroller.evaluate((element) => element.scrollTop)};
  }

  test('a phone list fills the screen, scrolls behind the dock, which stays in place, and fades out under the day pinned at the top', async ({
    page,
    bankData,
  }) => {
    const {scroller, scrollTop} = await phoneTransactions(page, bankData);
    expect(await phoneFrame(page)).toEqual({top: STATE_LINE, below: 0});
    const dock = await dockPlace(page);
    const fade = page.locator('main > [data-scroll-edge][data-on]');
    await expect(fade).toHaveCount(0);
    await scroller.evaluate((element) => element.scrollTo(0, 300));
    await expect.poll(scrollTop).toBe(300);
    await expect(fade).toHaveCount(1);
    const pinned = await scroller.evaluate((element) =>
      [...element.querySelectorAll('.pinned-paper')]
        .map((bar) => bar.getBoundingClientRect())
        .filter(({top}) => top <= element.getBoundingClientRect().top + 200)
        .map(({bottom}) => bottom),
    );
    expect(pinned.map(Math.round)).toContain(Math.round((await boxOf(fade)).y));
    expect(await dockPlace(page)).toEqual(dock);
    expect(
      await page.evaluate(() => document.documentElement.scrollHeight - window.innerHeight),
    ).toBe(0);
  });

  test("on a phone, another page opens at its top, Back returns to a scrolled list's place, its day pinned at once, and tapping the open page scrolls it to its top", async ({
    page,
    bankData,
  }) => {
    const {scrollTop} = await phoneTransactions(page, bankData);
    const {item} = sidebar(page);
    const {day, name, pin, pinnedAt} = await pinADay(page);
    const left = await scrollTop();
    expect(left).toBeGreaterThan(0);
    await item('Upcoming').tap();
    await expect(page.getByRole('heading', {level: 1})).toHaveText('Upcoming');
    expect(await scrollTop()).toBe(0);
    const arrival = await pinOnArrival(page, name);
    await page.goBack();
    const arrived = await arrival();
    expect(arrived.pin).toBe(pin);
    expect(arrived.firstSeenAt).toBeCloseTo(pinnedAt, 0);
    await expect.poll(scrollTop).toBe(left);
    expect((await boxOf(day)).y).toBeCloseTo(pinnedAt, 0);
    await item('Transactions').tap();
    await expect.poll(scrollTop).toBe(0);
  });

  test('offline, the phone list says at the top of the screen, clear of the page, that Wisp is offline and when its data was saved', async ({
    page,
    bankData,
    context,
  }) => {
    const {scroller} = await phoneTransactions(page, bankData);
    await context.setOffline(true);
    const offline = page.getByRole('status').filter({hasText: /^Offline/, visible: true});
    await expect(offline).toHaveText(/^Offline\s· updated \d\d:\d\d\s· Can't save changes$/);
    await expect(offline).toBeInViewport({ratio: 1});
    const {y, height} = await boxOf(offline);
    expect((await boxOf(scroller)).y).toBeGreaterThanOrEqual(y + height);
    await context.setOffline(false);
  });

  test('a phone turned sideways shows the list behind the dock, to its last row above it', async ({
    page,
    bankData,
  }) => {
    const {scroller, rows} = await phoneTransactions(page, bankData);
    await page.setViewportSize({width: 667, height: 375});
    await expect.poll(() => phoneFrame(page)).toEqual({top: STATE_LINE, below: 0});
    await expect(async () => {
      await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      await expect(rows.last()).toBeInViewport({ratio: 1, timeout: 500});
      const [last, dock] = [await boxOf(rows.last()), await boxOf(sidebar(page).navigation)];
      expect(last.y + last.height).toBeLessThanOrEqual(dock.y);
    }).toPass();
  });

  test('on a phone, Help shows its own header alone, and the offline label above it while Wisp is offline', async ({
    page,
    bankData,
    context,
  }) => {
    await addHistory(page, bankData);
    await page.goto('/help');
    const header = page.getByTestId('app-phone-header');
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    await expect(header).toBeHidden();
    expect((await boxOf(pageScroller(page))).y).toBe(STATE_LINE);
    await context.setOffline(true);
    await expect(
      page.getByRole('status').filter({hasText: /^Offline/, visible: true}),
    ).toBeInViewport({ratio: 1});
    await expect(header).toBeHidden();
    await context.setOffline(false);
  });
});

const statusPlace = (status: Locator) =>
  status.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const middle = box.y + box.height / 2;
    const scroller = document.querySelector('[data-page-scroller]')!.getBoundingClientRect();
    const covers = [...document.querySelectorAll('a, button, input')].filter((control) => {
      const own = control.getBoundingClientRect();
      const inPage = control.closest('[data-page-scroller]');
      const top = inPage ? Math.max(own.top, scroller.top) : own.top;
      return (
        own.left < box.right && own.right > box.left && top < box.bottom && own.bottom > box.top
      );
    });
    return {
      readable: [box.left + 2, (box.left + box.right) / 2, box.right - 2].every((x) =>
        element.contains(document.elementFromPoint(x, middle)),
      ),
      covers: covers.map((control) => control.getAttribute('aria-label') ?? control.textContent),
    };
  });

for (const width of [768, 999])
  test(`offline at ${width}px, the status and its time are readable on Home and over a scrolled Transactions list, and cover no control`, async ({
    page,
    bankData,
    context,
  }) => {
    await page.setViewportSize({width, height: 800});
    await addHistory(page, bankData);
    await page.goto('/');
    await expect(home(page).figure).toBeVisible();
    await expectLoaded(page);
    const status = page
      .getByRole('status')
      .filter({hasText: /^Offline\s· updated \d\d:\d\d\s· Can't save changes$/, visible: true});
    await context.setOffline(true);
    await expect(status).toBeVisible();
    expect(await statusPlace(status)).toEqual({readable: true, covers: []});
    await expectNoHorizontalOverflow(page);

    await context.setOffline(false);
    await sidebar(page).item('Transactions').click();
    await expect(transactionList(page).rows.first()).toBeVisible();
    await expectLoaded(page);
    await context.setOffline(true);
    await pageScroller(page).evaluate((element) => element.scrollTo(0, 300));
    await expect(status).toBeVisible();
    expect(await statusPlace(status)).toEqual({readable: true, covers: []});
  });

for (const width of [320, 390, 1000, 1440]) {
  test(`with 150% text at ${width}px the navigation keeps every label inside its item and nothing scrolls sideways`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width, height: 800});
    await addHistory(page, bankData);
    const {navigation} = sidebar(page);
    for (const [path, heading] of PAGES) {
      await page.goto(path);
      await expect(page.getByRole('heading', {level: 1, name: heading})).toBeVisible();
      await expectLoaded(page);
      await atLargeText(page, async () => {
        await expect(navigation).toBeVisible();
        await expectNoHorizontalOverflow(page);
        const clipped = await navigation.getByRole('link').evaluateAll((links) =>
          links
            .filter((link) => {
              const box = link.getBoundingClientRect();
              return [
                ...link.querySelectorAll(
                  'span:not(.sr-only, [data-nav-mark], :has(> [data-nav-mark]))',
                ),
              ].some((span) => {
                const inner = span.getBoundingClientRect();
                return (
                  inner.width > 0 && (inner.left < box.left - 0.5 || inner.right > box.right + 0.5)
                );
              });
            })
            .map((link) => link.textContent),
        );
        expect(clipped, path).toEqual([]);
      });
    }
  });
}

const EVERY_BAR = ['dock', 'search', 'day', 'bar'] as const;

test.describe('zoomed in', () => {
  test.use({deviceScaleFactor: 2});

  for (const {zoom, width, height, side, scrollsAway} of [
    {zoom: 2, width: 720, height: 450, side: 16, scrollsAway: []},
    {zoom: 2, width: 640, height: 400, side: 16, scrollsAway: []},
    {zoom: 2, width: 500, height: 450, side: 16, scrollsAway: []},
    {zoom: 4, width: 320, height: 256, side: 11, scrollsAway: EVERY_BAR},
    {zoom: 4, width: 320, height: 180, side: 11, scrollsAway: EVERY_BAR},
  ]) {
    test(`at ${zoom * 100}% zoom of a ${width * zoom} by ${height * zoom} window nothing scrolls sideways, the dock fits, and no control the keyboard reaches is covered, also while rows are picked and in a sheet${scrollsAway.length > 0 ? ', since everything scrolls with the page' : ''}`, async ({
      page,
      bankData,
    }) => {
      test.setTimeout(60_000);
      await page.setViewportSize({width, height});
      await addHistory(page, bankData);
      for (const [path, heading] of PAGES) {
        await page.goto(path);
        await expect(page.getByRole('heading', {level: 1, name: heading})).toBeVisible();
        await expectLoaded(page);
        await expectNoHorizontalOverflow(page);
        expect((await dockPlace(page)).x).toBeGreaterThanOrEqual(side);
      }

      await page.goto('/transactions');
      await expect(transactionList(page).rows.first()).toBeVisible();
      expect(await coveredStops(page)).toEqual([]);
      const bulk = bulkEditing(page);
      const menu = transactionsMenu(page);
      await chooseByKeyboard(menu, menu.select);
      await expect(bulk.cancel).toBeFocused();
      await expect(bulk.cancel).toBeInViewport({ratio: 1});
      expect(await coveredStops(page)).toEqual([]);

      const parts = {
        dock: sidebar(page).navigation,
        search: transactionList(page).search,
        day: page.locator('[data-group-heading]').first(),
        bar: bulk.bar,
      };
      for (const name of scrollsAway) {
        const part = parts[name];
        await pageScroller(page).evaluate(
          (scroller, past) => scroller.scrollBy(0, past),
          (await boxOf(part)).y + 20,
        );
        expect((await boxOf(part)).y, `the ${name} scrolls with the page`).toBeCloseTo(-20, 0);
      }

      await rowParts(transactionList(page).rows.nth(5)).open.click();
      await expect(bulk.count).toHaveText('1 selected');
      await bulk.category.click();
      await expect(bulk.option('Cash withdrawal')).toBeVisible();
      await bulk.sheet.getByRole('combobox', {name: 'Find category'}).focus();
      for (let option = 0; option < 8; option++) {
        await page.keyboard.press('ArrowDown');
        await expect(bulk.sheet.locator('[data-highlighted]')).toBeInViewport({ratio: 1});
      }
      await bulk.closeSheet();
      await rowParts(transactionList(page).rows.nth(5)).open.focus();
      await page.keyboard.press('Escape');
      await expect(menu.more).toBeFocused();
      await expect(menu.more).toBeInViewport({ratio: 1});

      const filters = filterPanel(page);
      await filters.open('Category');
      expect(await coveredStops(page)).toEqual([]);
      await filters.close();

      const transactions = sidebar(page).navigation.getByRole('link', {name: 'Transactions'});
      await transactions.focus();
      for (const crossed of [280, 600, 280]) {
        await page.setViewportSize({width, height: crossed});
        await expect(transactions).toBeFocused();
      }
    });
  }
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
  await expect(sidebar(page).navigation).toBeVisible();
}

test.describe('on an Android phone', () => {
  test.use({userAgent: ANDROID, isMobile: true, hasTouch: true});

  test('upright, the dock floats above the gesture bar and the page has room to end above the dock', async ({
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

    await expect.poll(() => dockPlace(page)).toMatchObject({below: 12 + inset, aboveDock: 12});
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

test("a phone's status bar takes the colour of the page under it, signed in and signed out, in either scheme and in a theme chosen against the phone's", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await addHistory(page, bankData);
  await page.goto('/');
  await expect(sidebar(page).navigation).toBeVisible();
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-restricted-syntax -- the status bar follows the system scheme, which this test sets.
    await page.emulateMedia({colorScheme});
    await page.reload();
    await expect(sidebar(page).navigation).toBeVisible();
    const {status, shown} = await statusBar(page);
    expect(status, colorScheme).toBe(shown);
  }
  await page.context().clearCookies();
  await page.goto('/login');
  await expect(sidebar(page).navigation).toHaveCount(0);
  for (const colorScheme of ['light', 'dark'] as const) {
    // eslint-disable-next-line no-restricted-syntax -- the status bar follows the system scheme, which this test sets.
    await page.emulateMedia({colorScheme});
    await page.reload();
    await expect(page.getByRole('heading', {level: 1})).toBeVisible();
    const {status, shown} = await statusBar(page);
    expect(status, colorScheme).toBe(shown);
  }
  await storeTheme(page, 'light');
  await page.reload();
  await expectTheme(page, 'light');
  await expect(page.getByRole('heading', {level: 1})).toBeVisible();
  const {status, shown} = await statusBar(page);
  expect(status, 'light on a dark phone').toBe(shown);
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
