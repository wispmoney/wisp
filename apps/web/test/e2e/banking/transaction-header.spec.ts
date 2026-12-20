import type {Page} from '@playwright/test';
import type {
  BankTransactionReviewCounts,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {TODAY, history} from '../../data/test-bank-data.data';
import {
  expect,
  filterPanel,
  sidebar,
  test,
  transactionDetails,
  transactionList,
} from '../../fixtures';
import {fulfillJson, worstCaseReply} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeDefaultFont,
  atLargeText,
  boxOf,
  brokenAmounts,
  contentBox,
  expectNoHorizontalOverflow,
  expectOnCard,
  expectTheme,
  pageScroller,
  storeTheme,
  visibleText,
} from '../../utils/layout';
import {transactionsUncategorized} from '../../utils/transaction-filters';

test.use({timezoneId: 'Europe/Amsterdam'});

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const SAVINGS_IBAN = 'NL91ABNA0417164300';
const LEDGER = /\/bank-transactions(\/totals|\/day-totals)?$/;
const KEPT_FILTERS = /^filter\[(date|uncategorized)\]/;

async function matchEveryRowInDateRange(page: Page) {
  await worstCaseReply(
    page,
    (url) => LEDGER.test(url.pathname),
    (route) => {
      const url = new URL(route.request().url());
      for (const key of [...url.searchParams.keys()])
        if (key.startsWith('filter[') && !KEPT_FILTERS.test(key)) url.searchParams.delete(key);
      return route.fallback({url: url.toString()});
    },
  );
}

async function overUncategorized(page: Page, uncategorized: number) {
  await worstCaseReply(page, '**/bank-transactions/review-counts', async (route) => {
    const response = await route.fetch();
    const counts = (await response.json()) as BankTransactionReviewCounts;
    await fulfillJson<BankTransactionReviewCounts>(route, {...counts, uncategorized}, response);
  });
}

async function everyFilterInForce(page: Page, bankData: BankData, {uncategorized = 6} = {}) {
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactions: history().map((candidate, index) => ({
          ...candidate,
          ...(index < uncategorized
            ? {category: null, categoryStatus: 'FAILED' as const, categorySource: null}
            : {category: 'HOUSING_AND_UTILITIES' as const}),
        })),
      },
      {iban: SAVINGS_IBAN},
    ],
  });
  await matchEveryRowInDateRange(page);
  await page.clock.setFixedTime(TODAY);
  const search = new URLSearchParams({
    date: JSON.stringify({from: '2025-01-03', to: '2026-10-28'}),
    bankAccountIds: JSON.stringify(bankAccounts.map(({id}) => id)),
    categories: JSON.stringify(['HOUSING_AND_UTILITIES', 'TAXES_AND_GOVERNMENT']),
    cashFlows: JSON.stringify(['SPENDING', 'INCOME']),
    categorySources: JSON.stringify(['AI', 'MANUAL']),
    baseAmount: 'PRESENT',
    categoryStatuses: JSON.stringify(['FAILED', 'CATEGORIZING']),
    recurringSeriesKey: '0123456789abcdef0123456789abcdef',
    merchantGroup: 'b_0123456789abcdef0123456789abcdef',
    incomeSource: 'Bartholomew Fitzgerald Northwind Industries Holdings',
    search: 'Aleksandra Wiśniewska-Kowalczyk Interior Design',
  });
  const uncategorizedSearch = new URLSearchParams(search);
  for (const key of ['date', 'categories', 'baseAmount']) uncategorizedSearch.delete(key);
  uncategorizedSearch.set('uncategorized', 'true');
  const list = transactionList(page);
  const chipList = page.getByRole('list', {name: 'Filters in force'});
  const toolbar = list.header;
  const footer = list.totals;
  const october = list.dayLabel('Thursday 1 October');
  const rail = page.getByRole('complementary', {name: 'Transaction details'});
  const firstDay = page.getByRole('main').getByRole('region').first();
  const toolbarLayout = async () => {
    const [bar, chipsBox, first, middles, fits] = await Promise.all([
      boxOf(toolbar),
      boxOf(chipList),
      boxOf(list.rows.first()),
      toolbar.evaluate((element) =>
        [...element.children]
          .filter((child) => child.getClientRects().length > 0)
          .map((child) => {
            const box = child.getBoundingClientRect();
            return Math.round(box.top + box.height / 2);
          }),
      ),
      toolbar.evaluate((element) => {
        const shown = [...element.children].filter((child) => child.getClientRects().length > 0);
        return (
          shown[shown.length - 1].getBoundingClientRect().right <=
            element.getBoundingClientRect().right + 0.5 &&
          [...element.querySelectorAll('button')].every(
            (button) => button.scrollWidth <= button.clientWidth,
          )
        );
      }),
    ]);
    return {
      top: bar.y,
      height: bar.height,
      rows: new Set(middles).size,
      fits,
      firstRow: Math.round(first.y),
      underChips: Math.round(first.y - chipsBox.y - chipsBox.height),
    };
  };
  const openRail = async () => {
    await list.rows.first().getByRole('button').first().click();
    await expect
      .poll(async () => {
        const [day, railBox] = await Promise.all([boxOf(firstDay), boxOf(rail)]);
        return railBox.x >= day.x + day.width;
      })
      .toBe(true);
    await animationsSettled(rail);
    await animationsSettled(firstDay);
  };
  const expectPinned = async (above: number, below: number) => {
    const scroller = pageScroller(page);
    const box = await boxOf(scroller);
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await page.mouse.wheel(0, 1500);
    await expect
      .poll(() => scroller.evaluate((element) => element.scrollTop))
      .toBeGreaterThan(1000);
    await expect.poll(async () => Math.round((await boxOf(october)).y)).toBe(Math.round(above));
    if ((await toolbar.evaluate((element) => getComputedStyle(element).position)) === 'sticky') {
      expect(Math.round((await boxOf(toolbar)).y)).toBe(Math.round(above - 48));
      await expect(toolbar).toHaveAttribute('data-stuck', 'true');
    }
    expect(Math.round((await boxOf(footer)).y + (await boxOf(footer)).height)).toBe(
      Math.round(below),
    );
    await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
    const atEnd = await boxOf(footer);
    expect(Math.round(atEnd.y + atEnd.height), 'the totals stay pinned at the end').toBe(
      Math.round(below),
    );
    for (const end of [list.rows.last(), list.loadMore]) {
      const endBox = await boxOf(end);
      expect(endBox.y + endBox.height, 'the totals clear the end of the list').toBeLessThanOrEqual(
        atEnd.y,
      );
    }
    await scroller.evaluate((element) => element.scrollTo(0, 0));
  };
  return {
    list,
    search,
    uncategorizedSearch,
    chipList,
    chips: list.chips,
    toolbar,
    footer,
    october,
    toolbarLayout,
    openRail,
    expectPinned,
  };
}

const phoneHeader = (page: Page) =>
  transactionList(page).header.locator('xpath=ancestor::header[1]');

test.describe('on a touch tablet with a keyboard', () => {
  test.use({viewport: {width: 1024, height: 768}, hasTouch: true});

  test('beside the rail on the uncategorized rows, with 99+ of them, the header keeps one line with the search as a button', async ({
    page,
    bankData,
  }) => {
    const {uncategorizedSearch, toolbarLayout, openRail, list} = await everyFilterInForce(
      page,
      bankData,
      {uncategorized: 120},
    );
    await page.goto(`/transactions?${uncategorizedSearch}`);
    await expect(transactionsUncategorized(page, 120)).toContainText('99+');
    await expect(list.categorize).toBeVisible();
    await openRail();
    expect(await toolbarLayout()).toMatchObject({height: 48, rows: 1, fits: true});
    await expect(list.search).toBeHidden();
    await expect(
      page.getByRole('button', {name: 'Search: Aleksandra Wiśniewska-Kowalczyk Interior Design'}),
    ).toBeVisible();
  });

  test('beside the rail, a six-figure uncategorized count stays whole by the title on one line', async ({
    page,
    bankData,
  }) => {
    const {search, toolbar, toolbarLayout, openRail} = await everyFilterInForce(page, bankData);
    await overUncategorized(page, 128400);
    await page.goto(`/transactions?${search}`);
    await expect(toolbar.getByRole('button', {name: '128,400 uncategorized'})).toBeVisible();
    await openRail();
    expect(await toolbarLayout()).toMatchObject({height: 48, rows: 1, fits: true});
    expect(
      await toolbar
        .getByRole('heading', {level: 1})
        .evaluate((element) => element.scrollWidth <= element.clientWidth),
    ).toBe(true);
  });
});

test('on a phone, a six-figure uncategorized count reads 99+ by the whole title, and leads the line under the header at 320px', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  await overUncategorized(page, 128400);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 360, height: 700});
  await page.goto('/transactions');
  const toolbar = transactionList(page).header;
  await expect(toolbar.getByRole('button', {name: '128,400 uncategorized'})).toHaveText('99+', {
    useInnerText: true,
  });
  expect(
    await toolbar
      .getByRole('heading', {level: 1})
      .evaluate((element) => element.scrollWidth <= element.clientWidth),
  ).toBe(true);
  await expectNoHorizontalOverflow(page);

  await page.setViewportSize({width: 320, height: 700});
  await expect(toolbar.getByRole('button', {name: '128,400 uncategorized'})).toBeHidden();
  const chip = page.getByRole('button', {name: '128,400 uncategorized'}).locator('visible=true');
  const [chipBox, header] = await Promise.all([boxOf(chip), boxOf(toolbar)]);
  expect(chipBox.y).toBeGreaterThanOrEqual(header.y + header.height);
  expect(await chip.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await expectNoHorizontalOverflow(page);
});

test('a window too short to spare the room pins no toolbar, day label or totals', async ({
  page,
  bankData,
}) => {
  const {search, chips, toolbar, footer, october} = await everyFilterInForce(page, bankData);
  await page.setViewportSize({width: 1440, height: 440});
  await page.goto(`/transactions?${search}`);
  await expect(chips).toHaveCount(10);
  const card = await contentBox(page);
  await pageScroller(page).evaluate(
    (scroller, by) => scroller.scrollBy(0, by),
    (await boxOf(october)).y - card.top + 200,
  );
  expect((await boxOf(toolbar)).y).toBeLessThan(card.top);
  expect((await boxOf(october)).y).not.toBe(card.top + 48);
  expect((await boxOf(footer)).y).toBeGreaterThan(card.bottom);
});

test('with a larger default font, the phone header stays in reach over the scrolled list', async ({
  page,
  bankData,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'The default font size is set through Chromium CDP.');
  const {search, chips, october} = await everyFilterInForce(page, bankData);
  await page.setViewportSize({width: 1100, height: 900});
  await page.goto(`/transactions?${search}`);
  await expect(chips).toHaveCount(10);
  await atLargeDefaultFont(page, async () => {
    const header = phoneHeader(page);
    await expect(header).toBeVisible();
    await pageScroller(page).evaluate(
      (scroller, by) => scroller.scrollBy(0, by),
      (await boxOf(october)).y + 200,
    );
    expect(Math.round((await boxOf(october)).y)).toBe(Math.round((await boxOf(header)).height));
    const more = await boxOf(header.getByRole('button', {name: 'More', exact: true}));
    await page.mouse.click(more.x + more.width / 2, more.y + more.height / 2);
    await expect(page.getByRole('menuitem', {name: 'Select'})).toBeVisible();
  });
});

test('with a larger default font, an open transaction leaves the toolbar in reach', async ({
  page,
  bankData,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'The default font size is set through Chromium CDP.');
  const {uncategorizedSearch, list} = await everyFilterInForce(page, bankData);
  await page.setViewportSize({width: 1200, height: 1000});
  await page.goto(`/transactions?${uncategorizedSearch}`);
  await expect(list.rows).toHaveCount(6);
  await atLargeDefaultFont(page, async () => {
    await list.rows.first().getByRole('button').first().click();
    const details = transactionDetails(page).root;
    await expect(details).toBeVisible();
    await animationsSettled(details);
    await expect(details).toHaveRole('dialog');
    const menuBox = await boxOf(
      page.getByRole('button', {name: /^Filter and sort/, includeHidden: true}),
    );
    expect(menuBox.x + menuBox.width, 'the menu clear of the open transaction').toBeLessThanOrEqual(
      1200,
    );
  });
});

async function expectChipsAndRows(page: Page, width: number, firstRowAbove: number) {
  const {chips, rows} = transactionList(page);
  const chipList = page.getByRole('list', {name: 'Filters in force'});
  const tops = await chips.evaluateAll((buttons) =>
    buttons.map((button) => Math.round(button.getBoundingClientRect().top)),
  );
  const scrolls = await chipList.evaluate((list) => {
    const scroller = list.closest<HTMLElement>('[data-radix-scroll-area-viewport]') ?? list;
    return scroller.scrollWidth > scroller.clientWidth;
  });
  expect(new Set(tops).size, `${width}px chip rows`).toBe(1);
  expect(scrolls, `${width}px chips scroll`).toBe(true);
  expect((await boxOf(rows.first())).y, `${width}px first row`).toBeLessThan(firstRowAbove);
  const twoCategories = chips.filter({hasText: 'Housing and utilities'});
  await expect(twoCategories).toHaveAttribute(
    'title',
    'Housing and utilities, Taxes and government',
  );
  await expect(twoCategories.getByRole('button', {name: /^Remove/})).toHaveAccessibleName(
    'Remove filter: Housing and utilities, Taxes and government',
  );
  expect(await brokenAmounts(page.getByRole('main'))).toEqual([]);
  await expectNoHorizontalOverflow(page);
}

for (const width of [1440, 1024]) {
  test(`keeps the header to one line, pinned beside the sidebar, and the totals pinned under the list, with every filter in force and the rail at ${width}px`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    const {list, search, chips, toolbar, footer, toolbarLayout, openRail, expectPinned} =
      await everyFilterInForce(page, bankData);
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${search}`);
    await expect(chips).toHaveCount(10);
    await expect.poll(() => visibleText(list.totals)).toMatch(/ 114 transactions /);
    await page.mouse.move(0, 0);
    const allLayout = await toolbarLayout();
    expect(allLayout, `${width}px toolbar`).toMatchObject({height: 48, rows: 1, fits: true});
    await expect(toolbar).not.toHaveAttribute('data-stuck');
    const card = await contentBox(page);
    await expectPinned(card.top + 48, card.bottom);
    const clear = page.getByRole('button', {name: 'Clear', exact: true});
    expect(Math.round((await boxOf(clear)).y), `${width}px Clear beside the chips`).toBe(
      Math.round((await boxOf(chips.first())).y),
    );
    const covered = list.rows.nth(12);
    const coveredBox = await boxOf(covered.getByRole('checkbox'));
    await pageScroller(page).evaluate(
      (scroller, by) => scroller.scrollBy(0, by),
      coveredBox.y + coveredBox.height - card.bottom + 8,
    );
    await list.rows
      .nth(11)
      .getByRole('button')
      .last()
      .evaluate((button) => button.focus({preventScroll: true}));
    await page.keyboard.press('Tab');
    await expect(covered.getByRole('checkbox')).toBeFocused();
    const focused = await boxOf(covered.getByRole('checkbox'));
    expect(
      focused.y + focused.height,
      `${width}px focused row clear of the totals`,
    ).toBeLessThanOrEqual((await boxOf(footer)).y);
    await pageScroller(page).evaluate((scroller) => scroller.scrollTo(0, 0));
    await openRail();
    expect(await toolbarLayout(), `${width}px toolbar beside the rail`).toEqual(allLayout);
    await expectChipsAndRows(page, width, 420);
  });
}

for (const width of [390, 320]) {
  test(`keeps the phone header to one line and the totals pinned above the tab bar, with every filter in force at ${width}px`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    const {list, search, chips, toolbarLayout, expectPinned} = await everyFilterInForce(
      page,
      bankData,
    );
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${search}`);
    await expect(chips).toHaveCount(10);
    await expect.poll(() => visibleText(list.totals)).toMatch(/ 114 transactions /);
    const [header, tabBar] = await Promise.all([
      boxOf(phoneHeader(page)),
      boxOf(sidebar(page).navigation),
    ]);
    await expectPinned(header.y + header.height, tabBar.y);
    expect(await toolbarLayout(), `${width}px header`).toMatchObject({
      height: 48,
      rows: 1,
      fits: true,
    });
    await expectChipsAndRows(page, width, 520);
  });
}

async function expectFilterRowsFit(page: Page, width: number, {minHeight = 0} = {}) {
  const {root, trigger} = filterPanel(page);
  await trigger.click();
  await animationsSettled(root);
  const panelBox = await boxOf(root);
  for (const row of await root.getByRole('listitem').getByRole('button').all()) {
    const box = await boxOf(row);
    expect(box.x + box.width, `${width}px filter row`).toBeLessThanOrEqual(
      panelBox.x + panelBox.width,
    );
    expect(await row.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
    expect(box.height, `${width}px filter row height`).toBeGreaterThanOrEqual(minHeight);
  }
  return root;
}

const LONG_BANK = 'Raiffeisenlandesbankgenossenschaftsverbandexample';

async function expectBankOptionsFitAtLargeText(page: Page, width: number) {
  const panel = await filterPanel(page).open('Bank accounts');
  await atLargeText(page, async () => {
    const options = panel.getByRole('option');
    await expect(options.filter({hasText: LONG_BANK})).toHaveCount(1);
    const paneBox = await boxOf(panel);
    for (const option of await options.all()) {
      const box = await boxOf(option);
      expect(box.x + box.width, `${width}px bank account option`).toBeLessThanOrEqual(
        paneBox.x + paneBox.width,
      );
      expect(await option.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(
        true,
      );
    }
  });
}

test('a long bank name fits on its option in the bank accounts panel at 150% text, at 1440 and 320px', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  await bankData({statementFiles: true, accounts: [{name: 'Example Card', bankName: LONG_BANK}]});
  await page.clock.setFixedTime(TODAY);
  for (const width of [1440, 320]) {
    await page.setViewportSize({width, height: 900});
    await page.goto('/transactions');
    await expectBankOptionsFitAtLargeText(page, width);
  }
});

for (const width of [1440, 1024]) {
  test(`with every filter in force, the filter menu fits each filter on its row at ${width}px`, async ({
    page,
    bankData,
  }) => {
    const {search, chips} = await everyFilterInForce(page, bankData);
    await storeTheme(page, 'light');
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${search}`);
    await expectTheme(page, 'light');
    await expect(chips).toHaveCount(10);
    const panel = await expectFilterRowsFit(page, width);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  });
}

for (const {width, theme} of [
  {width: 390, theme: 'light'},
  {width: 320, theme: 'dark'},
] as const) {
  test(`with every filter in force, the filter sheet fits each filter on a row a finger can hit at ${width}px in ${theme}`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    const {search, chips} = await everyFilterInForce(page, bankData);
    await storeTheme(page, theme);
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${search}`);
    await expectTheme(page, theme);
    await expect(chips).toHaveCount(10);
    const panel = await expectFilterRowsFit(page, width, {minHeight: 48});
    await expectOnCard(panel);
    await filterPanel(page).open('Newest first', 'Sort by');
    for (const option of await panel.getByRole('radio').all())
      expect((await boxOf(option)).height, `${width}px sort option`).toBeGreaterThanOrEqual(48);
    await filterPanel(page).open('Categories');
    const [sheet, options] = await Promise.all([
      panel.evaluate((element) => getComputedStyle(element).backgroundColor),
      panel.locator('[cmdk-root]').evaluate((element) => getComputedStyle(element).backgroundColor),
    ]);
    expect(sheet).not.toBe('rgba(0, 0, 0, 0)');
    expect(options, `${width}px options on the sheet`).toBe('rgba(0, 0, 0, 0)');
    for (const option of (await panel.getByRole('option').all()).slice(0, 4))
      expect((await boxOf(option)).height).toBeGreaterThanOrEqual(48);
    await expect(
      panel.locator('[data-radix-scroll-area-viewport]').getByPlaceholder('Search categories…'),
    ).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(panel).toBeHidden();
  });
}
