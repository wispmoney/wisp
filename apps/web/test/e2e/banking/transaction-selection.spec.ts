import type {Locator, Page} from '@playwright/test';
import {
  BANK_TRANSACTION_BULK_MAX_IDS,
  type TestBankDataRequest,
  type TestBankDataResponse,
} from '@wisp/contracts';

import {TODAY, history} from '../../data/test-bank-data.data';
import {
  bulkEditing,
  expect,
  filterPanel,
  messages,
  notice,
  rowParts,
  test,
  transactionDetails,
  transactionList,
  transactionsMenu,
} from '../../fixtures';
import {nextFrames} from '../../utils/bank-refresh';
import {chooseByKeyboard} from '../../utils/keyboard';
import {
  animationsSettled,
  boxOf,
  contentBox,
  effectiveOpacity,
  isRound,
  layoutShifts,
  pageScroller,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {countAfterToasts} from '../../utils/toasts';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

test.use({timezoneId: 'Europe/Amsterdam'});

const BY_AMOUNT = `/transactions?sort=${encodeURIComponent('{"by":"amount","order":"DESC"}')}`;

async function openHistory(page: Page, bankData: BankData) {
  await bankData({accounts: [{transactions: history()}]});
  await page.clock.install({time: TODAY});
  await page.goto('/transactions');
  const {rows} = transactionList(page);
  await expect(rows).toHaveCount(50);
  return {
    rows,
    row: (index: number) => rowParts(rows.nth(index)),
    bulk: bulkEditing(page),
    details: transactionDetails(page),
    list: transactionList(page),
  };
}

test.describe('on a computer', () => {
  test.use({viewport: {width: 1440, height: 900}});

  test('a row’s circle shows on hover in place of its tile, and picking it opens the bar without moving the list', async ({
    page,
    bankData,
  }) => {
    const {list, bulk, row} = await openHistory(page, bankData);
    const shown = (index: number) =>
      row(index).select.evaluate((element) => getComputedStyle(element).opacity);
    await page.mouse.move(0, 0);
    expect(await shown(1)).toBe('0');
    await expect(row(1).tile).toBeVisible();
    await row(1).root.hover();
    expect(await shown(1)).toBe('1');
    await expect(row(1).tile).toBeHidden();
    expect(await isRound(row(1).select)).toBe(true);

    const before = await Promise.all([row(0).root, row(1).root, list.totals].map(boxOf));
    await row(1).select.click();
    await expect(row(1).select).toBeChecked();
    await expect(bulk.count).toHaveText('1 selected');
    await animationsSettled(bulk.bar);
    expect(
      layoutShifts(before, await Promise.all([row(0).root, row(1).root, list.totals].map(boxOf))),
    ).toEqual([]);
    await page.mouse.move(0, 0);
    expect(await shown(2)).toBe('1');
    await expect(row(2).tile).toBeHidden();
    const readable = [list.totalsFigures.first(), list.totalsFigures.last(), list.totalsCount];
    expect(await Promise.all(readable.map(effectiveOpacity))).toEqual([1, 1, 1]);
  });

  test('a row’s circle sits exactly over its tile, in the list by day and in the list by amount with its dates', async ({
    page,
    bankData,
  }) => {
    const {row} = await openHistory(page, bankData);
    const middle = async (part: Locator) => {
      const {x, y, width, height} = await boxOf(part);
      return [x + width / 2, y + height / 2];
    };
    for (const path of ['/transactions', BY_AMOUNT]) {
      await page.goto(path);
      await page.mouse.move(0, 0);
      await expect(row(1).tile).toBeVisible();
      const tile = await middle(row(1).tile);
      await row(1).root.hover();
      await expect(row(1).tile).toBeHidden();
      expect(layoutShifts(tile, await middle(row(1).select)), path).toEqual([]);
    }
  });

  test('Shift picks a range drawn as one block per day, All takes every matching row and Clear drops them all and ends selecting', async ({
    page,
    bankData,
  }) => {
    const {list, bulk, row} = await openHistory(page, bankData);
    await row(0).root.hover();
    await row(0).select.click();
    await row(3).select.click({modifiers: ['Shift']});
    for (const index of [0, 1, 2, 3]) await expect(row(index).select).toBeChecked();
    await expect(bulk.count).toHaveText('4 selected');
    const ends = () => Promise.all([0, 1, 2, 3].map((index) => roundEnds(row(index).open)));
    expect(await ends()).toEqual(['top', 'bottom', 'top', 'bottom']);
    await row(2).select.click();
    await expect(bulk.count).toHaveText('3 selected');
    expect(await ends()).toEqual(['top', 'bottom', 'top bottom', 'top bottom']);

    await expect(bulk.all).toHaveText('All 120');
    await bulk.all.click();
    await expect(bulk.count).toHaveText('120 selected');
    await list.loadRows(100);
    await expect(row(99).select).toBeChecked();
    await bulk.clear.click();
    await expect(bulk.bar).toHaveCount(0);
    await expect(bulk.ended).toBeAttached();
    await expect(row(0).open).toBeFocused();
    await expect(page.getByRole('checkbox', {checked: true})).toHaveCount(0);
  });

  test('leaving for Home while selecting ends it: Back returns to the list with nothing selected, and Forward to Home', async ({
    page,
    bankData,
  }) => {
    const {bulk, row} = await openHistory(page, bankData);
    await row(0).root.hover();
    await row(0).select.click();
    await expect(bulk.count).toHaveText('1 selected');
    const home = page.getByRole('navigation', {name: 'Primary'}).getByRole('link', {name: 'Home'});
    await home.click();
    const title = page.getByRole('heading', {level: 1});
    await expect(title).not.toHaveText('Transactions');
    const address = page.url();
    for (const visit of ['first', 'second']) {
      await page.goBack();
      await expect(title).toHaveText('Transactions');
      await expect(row(0).open).toBeVisible();
      await nextFrames(page);
      await expect(bulk.bar).toHaveCount(0);
      await page.goForward();
      await expect(page, visit).toHaveURL(address);
      await nextFrames(page);
      expect(page.url(), visit).toBe(address);
    }
  });

  test('by keyboard, Shift+Space picks the focused row, Space and Shift+Space pick more, and Escape or dropping the last one ends it on that row', async ({
    page,
    bankData,
  }) => {
    const {bulk, row, details} = await openHistory(page, bankData);
    await row(2).open.click();
    await expect(details.root).toBeVisible();
    await row(0).open.focus();
    await page.keyboard.press('Shift+Space');
    await expect(bulk.count).toHaveText('1 selected');
    await expect(row(0).open).toHaveAttribute('aria-pressed', 'true');
    await expect(details.root).toHaveCount(0);
    await expect(row(0).open).toBeFocused();
    await row(2).open.focus();
    await page.keyboard.press('Shift+Space');
    await expect(bulk.count).toHaveText('3 selected');
    await page.keyboard.press('Space');
    await expect(bulk.count).toHaveText('2 selected');

    await bulk.category.focus();
    await page.keyboard.press('Enter');
    await expect(bulk.sheet).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(bulk.sheet).toHaveCount(0);
    await expect(bulk.category).toBeFocused();
    await expect(bulk.count).toHaveText('2 selected');
    await page.keyboard.press('Escape');
    await expect(bulk.bar).toHaveCount(0);
    await expect(row(0).open).toBeFocused();

    await page.keyboard.press('Shift+Space');
    await expect(bulk.count).toHaveText('1 selected');
    await page.keyboard.press('Space');
    await expect(bulk.bar).toHaveCount(0);
    await expect(row(0).open).toBeFocused();
    await expect(details.root).toHaveCount(0);
  });

  for (const width of [320, 390, 1000, 1440])
    test(`at ${width}px, Select transactions in the menu starts on Cancel selection by keyboard, leads on to the rows, moves none of them, and Cancel gives focus back`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 900});
      const {bulk, row} = await openHistory(page, bankData);
      const menu = transactionsMenu(page);
      await expect(page.getByText(/^\d+\suncategorized$|^All categorized$/)).toBeVisible();
      const places = () => Promise.all([0, 1, 2].map((index) => boxOf(row(index).root)));
      const before = await places();
      await menu.open();
      await expect(
        page
          .getByRole('main')
          .getByRole('button', {name: /^Select/, includeHidden: true})
          .or(menu.select),
      ).toHaveCount(1);
      await page.keyboard.press('Escape');
      await chooseByKeyboard(menu, menu.select);
      await expect(bulk.count).toHaveText('0 selected');
      await expect(bulk.cancel).toBeFocused();
      await animationsSettled(bulk.bar);
      expect(layoutShifts(before, await places())).toEqual([]);
      await page.keyboard.press('Tab');
      await expect(bulk.all).toBeFocused();
      await page.keyboard.press('Tab');
      await expect(row(0).open).toBeFocused();
      await page.keyboard.press('Space');
      await expect(bulk.count).toHaveText('1 selected');
      await page.keyboard.press('Tab');
      await expect(row(1).open).toBeFocused();
      await bulk.cancel.focus();
      await page.keyboard.press('Enter');
      await expect(bulk.bar).toHaveCount(0);
      await expect(menu.more.and(page.locator(':focus-visible'))).toBeFocused();
      expect(layoutShifts(before, await places())).toEqual([]);
    });

  test('while rows are picked, a row focused at the bottom of the page stays above the bar', async ({
    page,
    bankData,
  }) => {
    const {bulk, row} = await openHistory(page, bankData);
    await bulk.start();
    // Chromium: centres a row it has to scroll to.
    const reached = row(49).open;
    await pageScroller(page).evaluate(
      (scroller, bottom) => scroller.scrollBy(0, bottom),
      (await boxOf(reached)).y + (await boxOf(reached)).height - (await contentBox(page)).bottom,
    );
    await animationsSettled(bulk.bar);
    const covered = await boxOf(reached);
    expect(covered.y + covered.height, 'the row starts under the bar').toBeGreaterThan(
      (await boxOf(bulk.bar)).y + 1,
    );
    await reached.focus();
    const [reachedBox, barBox] = await Promise.all([boxOf(reached), boxOf(bulk.bar)]);
    expect(reachedBox.y + reachedBox.height).toBeLessThanOrEqual(barBox.y + 1);
  });

  test('one more than 500 rows picked one by one is refused with the way to change them all', async ({
    page,
    bankData,
  }) => {
    test.slow();
    const count = BANK_TRANSACTION_BULK_MAX_IDS + 2;
    await bankData({
      accounts: [
        {
          transactions: Array.from({length: count}, () => ({
            amount: '-1.00',
            bookingDate: '2026-11-10',
            description: 'Example Kiosk',
            counterpartyName: 'Example Kiosk',
          })),
        },
      ],
    });
    await page.goto('/transactions');
    const list = transactionList(page);
    const bulk = bulkEditing(page);
    await list.loadRows(count);
    await rowParts(list.rows.first()).open.focus();
    await page.keyboard.press('Shift+Space');
    await rowParts(list.rows.nth(count - 1)).open.click({modifiers: ['Shift']});
    await expect(notice(page).root).toHaveText('Select up to 500, or all 502 at once');
    expect(await countAfterToasts(page, messages(page))).toBe(1);
    await expect(bulk.count).toHaveText('1 selected');
    await rowParts(list.rows.nth(count - 3)).open.click({modifiers: ['Shift']});
    await expect(bulk.count).toHaveText('500 selected');

    await bulk.all.click();
    await expect(bulk.count).toHaveText('502 selected');
    await rowParts(list.rows.nth(count - 1)).open.click();
    await expect(bulk.count).toHaveText('501 selected');
    await expect(notice(page).root).toHaveText('Select up to 500, or all 502 at once');
    expect(await countAfterToasts(page, messages(page))).toBe(1);
    await expect(bulk.totals).toBeDisabled();
    await rowParts(list.rows.nth(count - 2)).open.click();
    await expect(bulk.count).toHaveText('500 selected');
    await expect(bulk.totals).toBeEnabled();
  });

  test('Select transactions with a transaction open closes it and leaves focus on Cancel selection', async ({
    page,
    bankData,
  }) => {
    const {bulk, row, details} = await openHistory(page, bankData);
    await row(2).open.click();
    await expect(details.root).toBeVisible();
    const menu = transactionsMenu(page);
    await chooseByKeyboard(menu, menu.select);
    await expect(details.root).toHaveCount(0);
    await expect(page).not.toHaveURL(/transactionId/);
    await nextFrames(page);
    await expect(bulk.cancel).toBeFocused();
  });

  for (const {matches, search} of [
    {matches: 120, search: ''},
    {matches: 2, search: 'Shop 12'},
  ])
    test(`with ${matches} matches, the bar keeps its size and place when All changes what is picked`, async ({
      page,
      bankData,
    }) => {
      const {bulk, row, list} = await openHistory(page, bankData);
      await list.search.fill(search);
      await expect(list.rows).toHaveCount(Math.min(50, matches));
      await bulk.start();
      await row(0).open.click();
      await animationsSettled(bulk.bar);
      const parts = [bulk.bar, bulk.cancel, bulk.category, bulk.tag, bulk.totals];
      const before = await Promise.all(parts.map(boxOf));
      const [category, tag, totals] = before.slice(2);
      expect([tag.width, totals.width]).toEqual([category.width, category.width]);
      await bulk.all.click();
      await expect(bulk.count).toHaveText(`${matches} selected`);
      expect(layoutShifts(before, await Promise.all(parts.map(boxOf)))).toEqual([]);
    });
});

const fillWhilePressed = (row: Locator) =>
  row.evaluate(
    (element) =>
      !element.hasAttribute('data-picked') && getComputedStyle(element, '::before').backgroundColor,
  );

const roundEnds = (row: Locator) =>
  row.evaluate((element) => {
    const fill = getComputedStyle(element, '::before');
    const radii = {top: fill.borderTopLeftRadius, bottom: fill.borderBottomLeftRadius};
    return Object.entries(radii)
      .filter(([, radius]) => radius !== '0px')
      .map(([end]) => end)
      .join(' ');
  });

async function fingerOn(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  type Point = {x: number; y: number};
  const middleOf = async (target: Locator): Promise<Point> => {
    const box = await boxOf(target);
    return {x: Math.round(box.x + box.width / 2), y: Math.round(box.y + box.height / 2)};
  };
  const send = (type: 'touchStart' | 'touchMove' | 'touchEnd', touchPoints: Point[]) =>
    cdp.send('Input.dispatchTouchEvent', {type, touchPoints});
  return {
    middleOf,
    down: (...points: Point[]) => send('touchStart', points),
    move: (point: Point) => send('touchMove', [point]),
    up: () => send('touchEnd', []),
  };
}

test.describe('on a phone', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  test('holding a row picks it in place and the bar takes the dock’s place, then taps pick and drop rows', async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
    const {bulk, row, details} = await openHistory(page, bankData);
    const finger = await fingerOn(page);
    const dock = page.getByRole('navigation', {name: 'Primary'});
    await expect(dock).toBeVisible();
    const before = await boxOf(row(1).root);
    await finger.down(await finger.middleOf(row(1).open));
    await page.clock.runFor(400);
    await expect(bulk.bar).toHaveCount(0);
    await page.clock.runFor(100);
    await expect(row(1).select).toBeChecked();
    await finger.up();
    await expect(bulk.count).toHaveText('1 selected');
    await expect(row(1).select).toBeChecked();
    await expect(details.root).toHaveCount(0);
    await expect(dock).toBeHidden();
    await expect(row(4).tile).toBeHidden();
    expect(layoutShifts(before, await boxOf(row(1).root))).toEqual([]);

    await row(2).open.tap();
    await expect(bulk.count).toHaveText('2 selected');
    await row(1).open.tap();
    await expect(row(1).select).not.toBeChecked();
    await expect(bulk.count).toHaveText('1 selected');
    await row(3).select.tap();
    await expect(bulk.count).toHaveText('2 selected');
    await bulk.cancel.tap();
    await expect(dock).toBeVisible();

    const logo = await finger.middleOf(row(3).tile);
    await page.mouse.move(logo.x, logo.y);
    // Playwright: an emulated finger never sets :active.
    await page.mouse.down();
    await expect
      .poll(() => fillWhilePressed(row(3).open))
      .toBe(await themeColour(page, 'row-selected'));
    await page.mouse.move(logo.x, 0);
    await page.mouse.up();
    await expect(bulk.bar).toHaveCount(0);
    await row(2).open.tap();
    await expect(details.root).toBeVisible();
  });

  for (const {list, path} of [
    {list: 'by day', path: '/transactions'},
    {list: 'by amount, with dates', path: BY_AMOUNT},
  ])
    test(`in the list ${list}, a tap on a row’s logo picks it, dropping the last one or Back ends selecting in place, Forward starts nothing, and the next Back leaves the page`, async ({
      page,
      bankData,
    }) => {
      const {bulk, row, details} = await openHistory(page, bankData);
      await page.goto('/accounts');
      await page.goto(path);
      await expect(row(9).tile).toBeVisible();
      const dock = page.getByRole('navigation', {name: 'Primary'});
      const scrollTop = () => pageScroller(page).evaluate((scroller) => scroller.scrollTop);
      await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 300));
      await expect.poll(scrollTop).toBe(300);
      const address = page.url();
      const tapEdgeOfLogo = async (index: number) => {
        const {x, y, width, height} = await boxOf(row(index).tile);
        await page.touchscreen.tap(x + width / 2, y + height / 2 + 21);
      };
      const place = await boxOf(row(6).root);
      await expect(row(6).select).toHaveCount(0);
      const expectEndedInPlace = async () => {
        await expect(bulk.bar).toHaveCount(0);
        await expect(bulk.ended).toBeAttached();
        await expect(dock).toBeVisible();
        await expect(row(6).open).toBeFocused();
        await nextFrames(page);
        await expect(details.root).toHaveCount(0);
        expect(await scrollTop()).toBe(300);
        expect(layoutShifts(place, await boxOf(row(6).root))).toEqual([]);
        expect(page.url()).toBe(address);
      };

      await tapEdgeOfLogo(6);
      await expect(row(6).select).toBeChecked();
      await expect(bulk.count).toHaveText('1 selected');
      await row(6).open.tap();
      await expectEndedInPlace();

      await tapEdgeOfLogo(6);
      await row(7).open.tap();
      await expect(bulk.count).toHaveText('2 selected');
      await page.goBack();
      await expectEndedInPlace();

      await tapEdgeOfLogo(6);
      await expect(bulk.count).toHaveText('1 selected');
      await bulk.cancel.tap();
      await expectEndedInPlace();
      await page.goForward();
      await expectEndedInPlace();

      const {x, width, y, height} = await boxOf(row(6).tile);
      await page.touchscreen.tap(x + width + 11, y + height / 2);
      await expect(details.root).toBeVisible();
      await expect(bulk.bar).toHaveCount(0);
      await page.goBack();
      await expect(details.root).toHaveCount(0);
      await page.goBack();
      await expect(page).toHaveURL(/\/accounts$/);
    });

  test('a reload while selecting ends it, then Back ends it at the end of the list without moving a row or ringing it, and the next Back leaves the page', async ({
    page,
    bankData,
  }) => {
    const {bulk, row, rows} = await openHistory(page, bankData);
    await page.goto('/accounts');
    await page.goto('/transactions');
    const tapLogo = async (index: number) => {
      const {x, y, width, height} = await boxOf(row(index).tile);
      await page.touchscreen.tap(x + width / 2, y + height / 2);
      await expect(bulk.count).toHaveText('1 selected');
    };
    await expect(row(2).tile).toBeVisible();
    await tapLogo(2);
    await page.reload();
    await expect(row(2).tile).toBeVisible();
    await expect(bulk.bar).toHaveCount(0);

    const toEnd = () =>
      pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, scroller.scrollHeight));
    await toEnd();
    await expect(rows).toHaveCount(100);
    await toEnd();
    await expect(rows).toHaveCount(120);
    await toEnd();
    await nextFrames(page);
    await tapLogo(117);
    await toEnd();
    await nextFrames(page);
    const place = await boxOf(row(117).root);
    await page.goBack();
    await expect(bulk.bar).toHaveCount(0);
    await expect(row(117).open).toBeFocused();
    await nextFrames(page);
    expect(layoutShifts(place, await boxOf(row(117).root))).toEqual([]);
    await expect(row(117).open.and(page.locator(':focus-visible'))).toHaveCount(0);
    await page.goBack();
    await expect(page).toHaveURL(/\/accounts$/);
  });

  test('a finger that scrolls, moves away or is joined by another picks nothing', async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A held finger is sent through Chromium CDP.');
    const {bulk, row} = await openHistory(page, bankData);
    const finger = await fingerOn(page);
    const at = await finger.middleOf(row(1).open);
    const expectNothingPicked = async (what: string) => {
      await page.clock.runFor(600);
      await nextFrames(page);
      await expect(bulk.bar, what).toHaveCount(0);
    };
    await finger.down(at);
    await finger.move({x: at.x, y: at.y - 40});
    await expectNothingPicked('scrolled');
    await finger.up();

    await finger.down(at);
    // Chromium: sends no move for a finger's first 15 px.
    await finger.move({x: at.x - 20, y: at.y});
    await expectNothingPicked('moved sideways');
    await finger.up();

    await finger.down(at);
    await finger.down(at, {x: at.x, y: at.y + 200});
    await expectNothingPicked('joined by a second finger');
    await finger.up();

    await finger.down(at);
    await pageScroller(page).evaluate((scroller) => scroller.scrollBy(0, 5));
    await expectNothingPicked('the list moved under it');
    await finger.up();
  });

  test('closing a sheet keeps the picked rows and the place in the list, and Forward after selecting ended opens neither again', async ({
    page,
    bankData,
  }) => {
    const {bulk, row} = await openHistory(page, bankData);
    await bulk.start();
    for (const index of [0, 1]) await row(index).open.tap();
    const scrollTop = () => pageScroller(page).evaluate((scroller) => scroller.scrollTop);
    await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 300));
    await expect.poll(scrollTop).toBe(300);
    await bulk.category.tap();
    await bulk.option('Groceries').tap();
    await expect(bulk.save).toHaveAccessibleName('Update 2 transactions');
    await bulk.sheet.getByRole('button', {name: 'Close'}).tap();
    await expect(bulk.sheet).toHaveCount(0);
    expect(await scrollTop()).toBe(300);
    await expect(bulk.count).toHaveText('2 selected');
    await bulk.cancel.tap();
    await expect(bulk.bar).toHaveCount(0);
    await page.goForward();
    await nextFrames(page);
    await expect(bulk.sheet).toHaveCount(0);
    await expect(bulk.bar).toHaveCount(0);
    expect(await scrollTop()).toBe(300);
  });

  test('a sheet keeps its search box in view while the on-screen keyboard opens over it and changes height', async ({
    page,
    bankData,
  }) => {
    await openHistory(page, bankData);
    // Playwright: no test browser shows an on-screen keyboard.
    const keyboard = (height: number) =>
      page.evaluate((shown) => {
        const viewport = window.visualViewport!;
        Object.defineProperty(viewport, 'height', {
          configurable: true,
          get: () => window.innerHeight - shown,
        });
        viewport.dispatchEvent(new Event('resize'));
      }, height);
    const inView = (field: Locator) =>
      field.evaluate((element) => {
        const box = element.getBoundingClientRect();
        return box.top >= 0 && box.bottom <= window.visualViewport!.height;
      });
    const bulk = bulkEditing(page);
    const sheets = [
      {
        open: () => filterPanel(page).open('Category'),
        search: page.getByRole('combobox', {name: 'Find category'}),
        layers: 2,
      },
      {
        open: async () => {
          await bulk.start();
          await rowParts(transactionList(page).rows.nth(0)).select.tap();
          await bulk.tag.tap();
        },
        search: page.getByRole('combobox', {name: 'Find or add a tag'}),
        layers: 1,
      },
      {
        open: () => bulk.category.tap(),
        search: page.getByRole('combobox', {name: 'Find category'}),
        layers: 1,
      },
    ];
    for (const [index, {open, search, layers}] of sheets.entries()) {
      await open();
      const sheet = page.getByRole('dialog');
      await sheet.evaluate((element) => {
        for (const animation of element.getAnimations()) {
          animation.pause();
          animation.currentTime = Number(animation.effect!.getComputedTiming().duration) / 4;
        }
      });
      await search.focus();
      await keyboard(320);
      await sheet.evaluate((element) => {
        for (const animation of element.getAnimations()) animation.finish();
      });
      await animationsSettled(sheet);
      await expect.poll(() => inView(search), `sheet ${index} over the keyboard`).toBe(true);
      expect((await boxOf(sheet)).y, `sheet ${index} over the keyboard`).toBeGreaterThanOrEqual(12);
      await keyboard(250);
      await expect.poll(() => inView(search), `sheet ${index} over a shorter keyboard`).toBe(true);
      await search.blur();
      await keyboard(0);
      await expect
        .poll(async () => {
          const {y, height} = await boxOf(sheet);
          return y + height;
        }, `sheet ${index} with the keyboard closed`)
        .toBe(page.viewportSize()!.height);
      // Safari: a browser bar or a rounded pixel also shortens the visual viewport.
      const limit = () => sheet.evaluate((element) => getComputedStyle(element).maxHeight);
      const ownLimit = await limit();
      await keyboard(40);
      expect(await limit(), `sheet ${index} with no keyboard`).toBe(ownLimit);
      await keyboard(0);
      for (let layer = 0; layer < layers; layer++) await page.keyboard.press('Escape');
      await expect(page.getByRole('dialog')).toHaveCount(0);
    }
  });

  test('crossing to the wide layout keeps the tag being typed for picked rows', async ({
    page,
    bankData,
  }) => {
    const {bulk, row} = await openHistory(page, bankData);
    await bulk.start();
    await row(0).select.tap();
    await bulk.tag.tap();
    const field = page.getByRole('combobox', {name: 'Find or add a tag'});
    await field.fill('Rome trip');
    await page.setViewportSize({width: 1200, height: 800});
    await expect(field).toBeVisible();
    await expect(field).toHaveValue('Rome trip');
    await page.keyboard.press('Escape');
    await expect(bulk.count).toHaveText('1 selected');
  });
});
