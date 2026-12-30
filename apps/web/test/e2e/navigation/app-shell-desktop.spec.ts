import type {Locator, Page} from '@playwright/test';
import type {BankTransactionReviewCounts} from '@wisp/contracts';

import {HOME_NOW} from '../../data/home-bank-data.data';
import {
  accountsPage,
  addDataPage,
  expect,
  home,
  settingsDialog,
  sidebar,
  test,
  toDo,
  transactionList,
} from '../../fixtures';
import {EMPTY_REVIEW_COUNTS, errorReply, holdRequests, mockApi} from '../../utils/api-mocks';
import {addHistory, pinADay} from '../../utils/app-shell';
import {
  allOf,
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
  marksInTheWay,
  pageColumn,
  pageScroller,
  setTextSize,
  smallTargets,
  stateLines,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {pinOnArrival} from '../../utils/placed';

// Playwright: page.route misses requests a service worker answers.
test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const REVIEW_COUNTS = '**/review-counts';
const HOME = /^https?:\/\/[^/]+\/(?:\?|$)/;

const pages = [
  {label: 'Transactions', url: /\/transactions(?:\?|$)/, title: 'Transactions · Wisp'},
  {label: 'Trends', url: /\/trends(?:\?|$)/, title: 'Trends · Wisp'},
  {label: 'Upcoming', url: /\/upcoming(?:\?|$)/, title: 'Upcoming · Wisp'},
  {label: 'Accounts', url: /\/accounts(?:\?|$)/, title: 'Accounts · Wisp'},
  {label: 'Home', url: HOME, title: 'Wisp'},
];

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

const columnScrollbar = (page: Page) =>
  pageColumn(page).locator(':scope > div > [data-orientation="vertical"]');

const navItem = (name: string) => (page: Page) => sidebar(page).item(name);

const itemLook = (item: Locator) =>
  item.evaluate((link) => {
    const style = getComputedStyle(link);
    const line = getComputedStyle(link, '::before');
    const icon = link.querySelector('svg')!;
    return {
      size: style.fontSize,
      weight: style.fontWeight,
      colour: style.color,
      height: link.getBoundingClientRect().height,
      underline:
        line.content === 'none' ? null : {height: line.height, colour: line.backgroundColor},
      icon: icon.getBoundingClientRect().width,
      stroke: getComputedStyle(icon).strokeWidth,
    };
  });

test.describe('the top bar', () => {
  test.use({viewport: {width: 1440, height: 560}});

  test.beforeEach(async ({page, bankData}) => {
    await addHistory(page, bankData);
  });

  test('spans the window with the wordmark, every page with the uncategorized count, and Search, To do and Settings at its end', async ({
    page,
  }) => {
    await page.goto('/');
    const {topBar, wordmark, navigation, search, settings} = sidebar(page);
    expect(await boxOf(topBar)).toEqual({x: 0, y: 0, width: 1440, height: 62});
    await expect(topBar).toHaveCSS('border-bottom-width', '1px');
    const mark = await boxOf(wordmark.locator('img').filter({visible: true}));
    expect({x: mark.x, height: mark.height}).toEqual({x: 72, height: 35});
    const links = navigation.getByRole('link');
    await expect(links).toHaveCount(5);
    for (const [index, name] of [
      'Home',
      'Transactions, 3 uncategorized',
      'Trends',
      'Upcoming',
      'Accounts',
    ].entries())
      await expect(links.nth(index)).toHaveAccessibleName(name);
    await expect(settings).toHaveCount(1);
    const end = await boxOf(settings);
    expect(end).toMatchObject({x: 1440 - 72 - 36, width: 36, height: 36});
    const [searchBox, toDoBox] = [await boxOf(search), await boxOf(toDo(page).button)];
    expect(toDoBox.x + toDoBox.width).toBe(end.x - 12);
    expect(searchBox.x + searchBox.width).toBe(toDoBox.x - 12);
    await expect(topBar.getByText('owner@example.com')).toHaveCount(0);
  });

  for (const width of [1000, 1440])
    for (const size of ['100%', '150%'])
      test(`at ${width}px with ${size} text, the pages in the bar keep equal gaps while the uncategorized count loads, stands between them or fails to load`, async ({
        page,
      }) => {
        await page.setViewportSize({width, height: 700});
        await setTextSize(page, size);
        const links = sidebar(page).navigation.getByRole('link');
        const places = async () => Promise.all((await allOf(links)).map(boxOf));
        const release = await holdRequests(page, REVIEW_COUNTS);
        await page.goto('/transactions');
        let before;
        try {
          await expect(links).toHaveCount(5);
          await expect.poll(() => release.held.length).toBeGreaterThan(0);
          before = await places();
        } finally {
          release();
        }
        const words = await Promise.all(
          ['Home', 'Transactions', 'Trends', 'Upcoming'].map((name) =>
            boxOf(sidebar(page).navigation.getByText(name, {exact: true})),
          ),
        );
        const gaps = words.map(({x, width}, at) => before[at + 1].x - x - width);
        expect(gaps[0]).toBeGreaterThan(20);
        expect(
          layoutShifts(
            gaps,
            gaps.map(() => gaps[0]),
          ),
        ).toEqual([]);

        for (const [uncategorized, shown] of [
          [0, null],
          [1, '1'],
          [12, '12'],
          [250, '99+'],
        ] as const) {
          await page.unrouteAll();
          await mockApi<BankTransactionReviewCounts>(page, REVIEW_COUNTS, {
            ...EMPTY_REVIEW_COUNTS,
            uncategorized,
          });
          await page.reload();
          await expect(links.nth(1)).toHaveAccessibleName(
            shown ? `Transactions, ${uncategorized} uncategorized` : 'Transactions',
          );
          expect(layoutShifts(before, await places())).toEqual([]);
          const counts = links.nth(1).locator('[data-nav-mark]');
          await expect(counts).toHaveText(shown ? [shown] : []);
          expect(await marksInTheWay(sidebar(page).navigation)).toEqual([]);
          await expectNoHorizontalOverflow(page);
        }
        const search = await boxOf(sidebar(page).search);
        const lastPage = before[before.length - 1];
        expect(search.x).toBeGreaterThanOrEqual(lastPage.x + lastPage.width);
        expect(search.x + search.width).toBeLessThanOrEqual(width);

        await page.unrouteAll();
        await errorReply(page, REVIEW_COUNTS, {status: 404});
        await page.reload();
        await expect(page.getByRole('alert')).toContainText("Couldn't load what's uncategorized.");
        expect(layoutShifts(before, await places())).toEqual([]);
      });

  test('underlines the open page in the action colour, or with a thicker line in the text colour where the browser forces colours, and a hovered item takes the action colour', async ({
    page,
  }) => {
    await page.goto('/');
    const [open, other] = [sidebar(page).item('Home'), sidebar(page).item('Trends')];
    await expect(open).toHaveAttribute('aria-current', 'page');
    const [action, soft] = [await themeColour(page, 'action'), await themeColour(page, 'ink-soft')];
    expect(await itemLook(open)).toEqual({
      size: '14.56px',
      weight: '530',
      colour: action,
      height: 61,
      underline: {height: '2px', colour: action},
      icon: 17,
      stroke: '2.2px',
    });
    expect(await itemLook(other)).toMatchObject({
      colour: soft,
      underline: null,
      stroke: '1.85px',
    });
    await other.hover();
    await expect(other).toHaveCSS('color', action);

    await page.emulateMedia({forcedColors: 'active'});
    const text = await themeColour(page, 'forced-edge');
    expect((await itemLook(open)).underline).toEqual({height: '4px', colour: text});
    await expect(sidebar(page).topBar).toHaveCSS('border-bottom-width', '1px');
  });

  test('sits over the page column, which scrolls inside under its own bar that widens on hover and while dragged', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(home(page).figure).toBeVisible();
    await expectLoaded(page);
    expect(await columnState(page)).toEqual({
      box: {x: 0, y: 62, width: 1440, height: 560 - 62},
      scrolls: true,
      windowScrolls: false,
    });
    await expect(pageScroller(page)).toHaveCSS('scrollbar-width', 'none');
    const bar = columnScrollbar(page);
    await expect(bar).toBeVisible();
    const thumb = bar.locator('div');
    const partInView = await pageScroller(page).evaluate(
      ({clientHeight, scrollHeight}) => clientHeight / scrollHeight,
    );
    await expect
      .poll(async () => (await boxOf(thumb)).height / (await boxOf(bar)).height)
      .toBeCloseTo(partInView, 1);
    const thumbFit = async () => {
      const [strip, box] = await Promise.all([boxOf(bar), boxOf(thumb)]);
      return {
        bar: strip.width,
        thumb: box.width,
        edge: strip.x + strip.width - (box.x + box.width),
      };
    };
    const [resting, reached] = [
      await themeColour(page, 'scrollbar-thumb'),
      await themeColour(page, 'scrollbar-thumb-held'),
    ];
    expect(resting).not.toBe(reached);
    await expect(thumb).toHaveCSS('background-color', resting);
    expect(await thumbFit()).toEqual({bar: 10, thumb: 6, edge: 0});
    const [strip, box] = await Promise.all([boxOf(bar), boxOf(thumb)]);
    await page.mouse.move(strip.x + strip.width / 2, strip.y + strip.height - 20);
    await expect.poll(thumbFit).toEqual({bar: 10, thumb: 10, edge: 0});
    await expect(thumb).toHaveCSS('background-color', reached);
    await page.mouse.move(strip.x - 200, strip.y + strip.height / 2);
    await expect.poll(thumbFit).toEqual({bar: 10, thumb: 6, edge: 0});
    await page.mouse.move(box.x + 3, box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(strip.x - 200, box.y + box.height / 2);
    await expect.poll(thumbFit).toEqual({bar: 10, thumb: 10, edge: 0});
    await page.mouse.up();
    await setTextSize(page, '150%');
    await expect.poll(thumbFit).toEqual({bar: 15, thumb: 9, edge: 0});
  });

  test('the mouse wheel scrolls the page column while the window stays at its top', async ({
    page,
  }) => {
    await page.goto('/');
    await expect(home(page).figure).toBeVisible();
    await expectLoaded(page);
    const viewport = pageScroller(page);
    await viewport.hover();
    await page.mouse.wheel(0, 300);
    await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
  });

  for (const {label, url, title} of pages) {
    const [from, fromLabel] = label === 'Home' ? ['/accounts', 'Accounts'] : ['/', 'Home'];

    test(`opens ${label} under its own tab title and marks it as the current page`, async ({
      page,
    }) => {
      await page.goto(from);
      const {item, current} = sidebar(page);
      await expect(item(fromLabel)).toHaveAttribute('aria-current', 'page');
      await item(label).click();
      await expect(page).toHaveURL(url);
      await expect(page).toHaveTitle(title);
      await expect(item(label)).toHaveAttribute('aria-current', 'page');
      await expect(current).toHaveCount(1);
      await expect(page.getByRole('heading', {level: 1})).toHaveText(label);
    });
  }

  test('Tab moves from the wordmark through the pages in order, and Enter opens the focused one', async ({
    page,
  }) => {
    await page.goto('/upcoming');
    const {wordmark, item} = sidebar(page);
    await wordmark.focus();
    for (const label of ['Home', 'Transactions', 'Trends']) {
      await page.keyboard.press('Tab');
      await expect(item(label)).toBeFocused();
    }
    await page.keyboard.press('Enter');
    await expect(page).toHaveURL(/\/trends(?:\?|$)/);
    await expect(item('Trends')).toHaveAttribute('aria-current', 'page');
  });

  test('opens Settings with its button marked in place of the page, and leaving Settings returns to that page', async ({
    page,
  }) => {
    await page.goto('/trends');
    const {settings, item, current} = sidebar(page);
    await expect(item('Trends')).toHaveAttribute('aria-current', 'page');
    await settings.click();
    await expect(page).toHaveURL(/\/settings\/preferences$/);
    await expect(page).toHaveTitle('Settings · Wisp');
    await expect(settingsDialog(page).root).toBeVisible();
    const action = await themeColour(page, 'action');
    await expect(settings).toHaveAttribute('aria-current', 'page');
    await expect(settings).toHaveCSS('color', action);
    expect(
      await settings.locator('span').evaluate((mark) => {
        const {height, bottom} = mark.getBoundingClientRect();
        return {height, bottom, colour: getComputedStyle(mark).backgroundColor};
      }),
    ).toEqual({height: 2, colour: action, bottom: 62});
    await expect(current).toHaveCount(0);

    await settingsDialog(page).close.click();
    await expect(page).toHaveURL(/\/trends(?:\?|$)/);
    await expect(settingsDialog(page).root).toHaveCount(0);
    await expect(settings).not.toHaveAttribute('aria-current');
    await expect(settings).not.toHaveCSS('color', action);
    await expect(current).toHaveAccessibleName('Trends');
  });

  test('the wordmark opens Home, whose Add data leads back to it', async ({page}) => {
    await page.goto('/trends');
    await sidebar(page).wordmark.click();
    await expect(page).toHaveURL(HOME);
    await sidebar(page).addData.click();
    const sheet = addDataPage(page).root;
    await expect(sheet.getByRole('heading', {name: 'Add data'})).toBeVisible();
    await sheet.getByRole('button', {name: 'Home', exact: true}).click();
    await expect(sheet).toBeHidden();
    await expect(page).toHaveURL(HOME);
  });

  test('is taller in a tall window, and below 1211px shows its items by name alone', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    await page.goto('/');
    const {topBar, wordmark, item} = sidebar(page);
    await expect.poll(async () => (await boxOf(topBar)).height).toBe(75);
    const [mark, first] = await Promise.all([boxOf(wordmark), boxOf(item('Home'))]);
    expect(first.x - (mark.x + mark.width)).toBeCloseTo(14 + 43.2, 0);

    await page.setViewportSize({width: 1100, height: 900});
    await expect(item('Home').locator('svg')).toBeHidden();
    const [homeItem, transactions, label] = await Promise.all([
      boxOf(item('Home')),
      boxOf(item('Transactions')),
      boxOf(item('Home').getByText('Home', {exact: true})),
    ]);
    expect(transactions.x - (homeItem.x + homeItem.width)).toBeCloseTo(23.1, 0);
    expect({x: label.x, width: label.width}).toEqual({x: homeItem.x, width: homeItem.width});
  });

  for (const {width, at, text} of [
    {width: 1000, at: atUsualText, text: 'usual'},
    {width: 1000, at: atLargeText, text: '150%'},
    {width: 1440, at: atLargeText, text: '150%'},
  ])
    test(`offline at ${width}px with ${text} text, the top bar says since when and what is off, whole and clear of the navigation`, async ({
      page,
      context,
    }) => {
      await page.setViewportSize({width, height: 900});
      await page.goto('/');
      await expect(home(page).figure).toBeVisible();
      await expectLoaded(page);
      const {topBar, item, settings} = sidebar(page);
      await page.clock.setFixedTime(new Date(HOME_NOW.getTime() + 2 * 86_400_000));
      await context.setOffline(true);
      const words = topBar.getByRole('status').locator('[data-state-line]');
      await at(page, async () => {
        await expect(words).toHaveText(
          /^Offline\s· updated \d+\s[A-Z][a-z]{2},\s\d\d:\d\d\s· Can't save changes$/,
        );
        const [line, bar, last, profile, icon] = await Promise.all(
          [words, topBar, item('Accounts'), settings, words.locator('svg')].map(boxOf),
        );
        expect(line.y).toBeGreaterThanOrEqual(bar.y);
        expect(line.y + line.height).toBeLessThanOrEqual(bar.y + bar.height);
        expect(line.x).toBeGreaterThanOrEqual(last.x + last.width);
        expect(line.x + line.width).toBeLessThanOrEqual(profile.x);
        const written = await stateLines(words);
        expect(written.length).toBeLessThanOrEqual(2);
        for (const {text: said, right} of written) {
          expect(said.trim()).not.toMatch(/^·|·$/);
          expect(right).toBeCloseTo(line.x + line.width, 0);
        }
        expect(icon.x + icon.width).toBeLessThanOrEqual(written[0].left);
        expect(written[0].left - icon.x - icon.width).toBeLessThan(12);
        expect(Math.abs(icon.y + icon.height / 2 - written[0].middle)).toBeLessThan(1);
        const letters = await words.evaluate((e) =>
          Number.parseFloat(getComputedStyle(e).fontSize),
        );
        expect(icon.height / letters).toBeCloseTo(1.28, 1);
      });
    });
});

test('crossing 1000px either way swaps the top bar and the dock and keeps the open page and its scroll place', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1280, height: 800});
  await addHistory(page, bankData);
  await page.goto('/transactions');
  const viewport = pageScroller(page);
  await expect(transactionList(page).rows.first()).toBeVisible();
  await expectLoaded(page);
  await viewport.evaluate((element) => {
    element.scrollTo({top: 300});
    element.dataset.kept = 'yes';
  });
  await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBe(300);
  const {navigation, item, wordmark} = sidebar(page);
  for (const {width, position, wide} of [
    {width: 999, position: 'fixed', wide: false},
    {width: 1000, position: 'static', wide: true},
    {width: 999, position: 'fixed', wide: false},
  ]) {
    await page.setViewportSize({width, height: 800});
    await expect(page).toHaveURL(/\/transactions(?:\?|$)/);
    expect(
      await viewport.evaluate((element) => ({kept: element.dataset.kept, top: element.scrollTop})),
    ).toEqual({kept: 'yes', top: 300});
    await expect(item('Transactions')).toHaveAttribute('aria-current', 'page');
    await expect(navigation).toHaveCSS('position', position);
    await expect(wordmark).toBeVisible({visible: wide});
    await expect(item('Accounts')).toBeVisible({visible: wide});
    await expectNoHorizontalOverflow(page);
  }
});

for (const width of [1000, 1440])
  test(`with a mouse at ${width}px, another page opens at its top and Back returns the page column to a scrolled list's place, its day pinned at once`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await addHistory(page, bankData);
    await page.goto('/transactions');
    const viewport = pageScroller(page);
    const scrollTop = () => viewport.evaluate((element) => element.scrollTop);
    const {totals} = transactionList(page);
    await expect(totals).toBeVisible();
    const {day, name, pin, pinnedAt} = await pinADay(page);
    const left = await scrollTop();
    expect(left).toBeGreaterThan(0);
    await sidebar(page).item('Accounts').click();
    await expect(page.getByRole('heading', {level: 1})).toHaveText('Accounts');
    expect(await scrollTop()).toBe(0);
    const arrival = await pinOnArrival(page, name);
    await page.goBack();
    const arrived = await arrival();
    expect(arrived.pin).toBe(pin);
    expect(arrived.firstSeenAt).toBeCloseTo(pinnedAt, 0);
    await expect(totals).toBeVisible();
    await expect.poll(scrollTop).toBe(left);
    expect((await boxOf(day)).y).toBeCloseTo(pinnedAt, 0);
  });

test("with a mouse, the page column's bar runs to the bottom and stays clear of the Transactions search line pinned over it", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await addHistory(page, bankData);
  await page.goto('/transactions');
  const viewport = pageScroller(page);
  await expect(transactionList(page).rows.first()).toBeVisible();
  const trackEnd = async () => {
    const [track, shown] = await Promise.all([boxOf(columnScrollbar(page)), boxOf(viewport)]);
    return Math.round(shown.y + shown.height - (track.y + track.height));
  };
  await expect.poll(trackEnd).toBe(0);
  await page.setViewportSize({width: 1440, height: 440});
  await expect.poll(trackEnd).toBe(0);
  await page.setViewportSize({width: 1024, height: 600});
  await viewport.hover();
  await page.mouse.wheel(0, 120);
  const {toolbar} = transactionList(page);
  await expect.poll(async () => (await boxOf(toolbar)).y).toBe((await boxOf(viewport)).y);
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

test.describe('on a tablet', () => {
  test.use({viewport: {width: 1024, height: 560}, hasTouch: true, isMobile: true});

  test("the page column scrolls natively, with the touch screen's own bar, under a top bar whose items are finger-sized", async ({
    page,
    bankData,
  }) => {
    await addHistory(page, bankData);
    await page.goto('/');
    await expect(sidebar(page).wordmark).toBeVisible();
    expect(await page.evaluate(() => matchMedia('(pointer: coarse)').matches)).toBe(true);
    const viewport = pageScroller(page);
    await expect(viewport).toHaveCSS('scrollbar-width', 'auto');
    await expect(columnScrollbar(page)).toHaveCount(0);
    await viewport.evaluate((element) => element.scrollBy(0, 300));
    await expect.poll(() => viewport.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    expect(await smallTargets(sidebar(page).topBar)).toEqual([]);
  });
});

for (const {width, accounts} of [
  {width: 390, accounts: (page: Page) => home(page).phoneBalance},
  {width: 1280, accounts: navItem('Accounts')},
]) {
  test.describe(`at ${width}px`, () => {
    test.use({viewport: {width, height: 844}});

    test.beforeEach(async ({page, bankData}) => {
      await addHistory(page, bankData);
      await page.goto('/');
    });

    const expectFits = async (page: Page) => {
      await expectLoaded(page);
      await expectNoHorizontalOverflow(page);
    };

    for (const {name, way, url} of [
      {name: 'Transactions', way: navItem('Transactions'), url: /\/transactions/},
      {name: 'Trends', way: navItem('Trends'), url: /\/trends/},
      {name: 'Upcoming', way: navItem('Upcoming'), url: /\/upcoming/},
      {name: 'Accounts', way: accounts, url: /\/accounts/},
    ])
      test(`${name} opens from Home, fits, and Back returns to Home`, async ({page}) => {
        await way(page).click();
        await expect(page).toHaveURL(url);
        await expect(page.getByRole('heading', {level: 1, name})).toBeVisible();
        await expectFits(page);
        await page.goBack();
        await expect(page).toHaveURL(HOME);
        await expect(home(page).title).toBeVisible();
      });

    test('a category opens from Trends, fits, and Back returns to Trends', async ({page}) => {
      await sidebar(page).item('Trends').click();
      await page
        .getByRole('region', {name: 'By category'})
        .getByRole('listitem')
        .getByRole('link')
        .first()
        .click();
      await expect(page).toHaveURL(/\/trends\/categories\//);
      const category = page.getByRole('heading', {level: 1}).filter({hasNotText: /^Trends$/});
      await expect(category).toBeVisible();
      await expectFits(page);
      await page.goBack();
      await expect(page).toHaveURL(/\/trends(?:\?[^]*)?$/);
      await expect(category).toBeHidden();
    });

    test('an account opens from Accounts, fits, and Escape returns to Accounts', async ({page}) => {
      await accounts(page).click();
      const {accounts: rows, panel} = accountsPage(page);
      await rows.first().click();
      await expect(page).toHaveURL(/\/accounts\?accountId=/);
      await expect(panel).toBeVisible();
      await animationsSettled(panel);
      await expectFits(page);
      await page.keyboard.press('Escape');
      await expect(page).toHaveURL(/\/accounts(?:\?[^]*)?$/);
      await expect(panel).toBeHidden();
    });
  });
}
