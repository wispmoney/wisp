import type {Locator, Page} from '@playwright/test';
import type {
  BankTransactionReviewCounts,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {TODAY, history} from '../../data/test-bank-data.data';
import {worstCaseBank, worstRows} from '../../data/transaction-worst-case.data';
import {
  expect,
  filterPanel,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {fulfillJson, worstCaseReply} from '../../utils/api-mocks';
import {
  UNDER_THE_LID,
  animationsSettled,
  atLargeDefaultFont,
  atLargeText,
  boxOf,
  contentBox,
  expectNoHorizontalOverflow,
  expectTheme,
  layoutShifts,
  outside,
  pageScroller,
  storeTheme,
  textFits,
  wheelPage,
} from '../../utils/layout';
import {transactionsUncategorized} from '../../utils/transaction-filters';
import {categoryWhole, seedWorstCase} from '../../utils/worst-case';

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

function everyFilter(bankAccounts: TestBankDataResponse['bankAccounts']) {
  return new URLSearchParams({
    date: JSON.stringify({from: '2025-01-03', to: '2026-10-28'}),
    bankAccountIds: JSON.stringify(bankAccounts.map(({id}) => id)),
    categories: JSON.stringify(['HOUSING_AND_UTILITIES', 'TAXES_AND_GOVERNMENT']),
    cashFlows: JSON.stringify(['SPENDING', 'INCOME']),
    categorySources: JSON.stringify(['AI', 'MANUAL']),
    baseAmount: 'MISSING',
    categoryStatuses: JSON.stringify(['FAILED', 'CATEGORIZING']),
    recurringSeriesKey: '0123456789abcdef0123456789abcdef',
    merchantGroup: 'b_0123456789abcdef0123456789abcdef',
    incomeSource: 'Bartholomew Fitzgerald Northwind Industries Holdings',
    search: 'Aleksandra Wiśniewska-Kowalczyk Interior Design',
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
  const search = everyFilter(bankAccounts);
  const uncategorizedSearch = new URLSearchParams(search);
  for (const key of ['date', 'categories', 'baseAmount']) uncategorizedSearch.delete(key);
  uncategorizedSearch.set('uncategorized', 'true');
  const list = transactionList(page);
  return {
    ...list,
    search,
    uncategorizedSearch,
    searchBox: list.search,
  };
}

const coversRows = (bar: Locator) =>
  bar.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const hit = document.elementFromPoint(box.x + box.width / 2, box.y + box.height - 2);
    return !!hit && element.contains(hit);
  });

async function expectSearchLineBesideDetails(page: Page) {
  const {search, filters, rows} = transactionList(page);
  await rows.first().getByRole('button').click();
  const details = transactionDetails(page).root;
  await expect(details).toBeVisible();
  await animationsSettled(details);
  const [field, button, side] = await Promise.all([boxOf(search), boxOf(filters), boxOf(details)]);
  expect(Math.abs(field.y + field.height / 2 - button.y - button.height / 2)).toBeLessThan(1);
  expect(button.x).toBeGreaterThanOrEqual(field.x + field.width);
  expect(button.x + button.width, 'Filters clear of the open transaction').toBeLessThanOrEqual(
    side.x,
  );
}

test.describe('on a touch tablet with a keyboard', () => {
  test.use({viewport: {width: 1024, height: 768}, hasTouch: true});

  test('beside an open transaction on the uncategorized rows, with 99+ of them, the search and Filters keep one line', async ({
    page,
    bankData,
  }) => {
    const {uncategorizedSearch, categorize, searchBox} = await everyFilterInForce(page, bankData, {
      uncategorized: 120,
    });
    await page.goto(`/transactions?${uncategorizedSearch}`);
    await expect(transactionsUncategorized(page, 120)).toContainText('99+');
    await expect(categorize).toBeVisible();
    await expectSearchLineBesideDetails(page);
    await expect(searchBox).toHaveValue('Aleksandra Wiśniewska-Kowalczyk Interior Design');
    await expectNoHorizontalOverflow(page);
  });

  test('beside an open transaction, a six-figure uncategorized count stays whole on the line under the search', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await overUncategorized(page, 128400);
    await page.clock.setFixedTime(TODAY);
    await page.goto('/transactions');
    await expectSearchLineBesideDetails(page);
    const count = page.getByRole('button', {name: '128,400 uncategorized'});
    const [countBox, bar] = await Promise.all([boxOf(count), boxOf(transactionList(page).toolbar)]);
    expect(countBox.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(await textFits(count)).toBe(true);
    expect(await textFits(transactionList(page).title)).toBe(true);
  });
});

for (const width of [360, 320]) {
  test(`on a phone, a six-figure uncategorized count fits whole on the line under the search at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{transactions: history()}]});
    await overUncategorized(page, 128400);
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize({width, height: 700});
    await page.goto('/transactions');
    const {toolbar, title} = transactionList(page);
    const count = page.getByRole('button', {name: '128,400 uncategorized'});
    await expect(count).toBeVisible();
    const [countBox, bar] = await Promise.all([boxOf(count), boxOf(toolbar)]);
    expect(countBox.y).toBeGreaterThanOrEqual(bar.y + bar.height);
    expect(countBox.x + countBox.width).toBeLessThanOrEqual(width);
    expect(await textFits(count)).toBe(true);
    expect(await textFits(title)).toBe(true);
    await expectNoHorizontalOverflow(page);
  });
}

test('in a short window, the pinned search line leaves room for rows under it', async ({
  page,
  bankData,
}) => {
  const {search, chips, toolbar, rows} = await everyFilterInForce(page, bankData);
  await page.setViewportSize({width: 1440, height: 440});
  await page.goto(`/transactions?${search}`);
  await expect(chips).toHaveCount(10);
  await expect(rows).toHaveCount(50);
  await wheelPage(page.getByRole('main'), 600);
  const [card, bar] = [await contentBox(page), await boxOf(toolbar)];
  expect(Math.round(bar.y)).toBe(Math.round(card.top) - UNDER_THE_LID);
  await expect(chips.first(), 'the filters scroll with the page').not.toBeInViewport();
  expect(bar.y + bar.height).toBeLessThan((card.top + card.bottom) / 2);
  const row = await boxOf(rows.first());
  expect(card.bottom - bar.y - bar.height).toBeGreaterThan(row.height * 3);
});

test('with a larger default font, the search line stays in reach over the scrolled list', async ({
  page,
  bankData,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'The default font size is set through Chromium CDP.');
  const {search, chips, toolbar, filters, rows} = await everyFilterInForce(page, bankData);
  await page.setViewportSize({width: 1200, height: 900});
  await page.goto(`/transactions?${search}`);
  await expect(chips).toHaveCount(10);
  await expect(rows).toHaveCount(50);
  await atLargeDefaultFont(page, async () => {
    await wheelPage(page.getByRole('main'), 1200);
    expect(Math.round((await boxOf(toolbar)).y)).toBe(
      Math.round((await contentBox(page)).top) - UNDER_THE_LID,
    );
    expect(await coversRows(toolbar)).toBe(true);
    const button = await boxOf(filters);
    await page.mouse.click(button.x + button.width / 2, button.y + button.height / 2);
    await expect(filterPanel(page).heading('Filters')).toBeVisible();
  });
});

test('with a larger default font, an open transaction leaves the search line in reach', async ({
  page,
  bankData,
  browserName,
}) => {
  test.skip(browserName !== 'chromium', 'The default font size is set through Chromium CDP.');
  const {uncategorizedSearch, rows} = await everyFilterInForce(page, bankData);
  await page.setViewportSize({width: 1200, height: 1000});
  await page.goto(`/transactions?${uncategorizedSearch}`);
  await expect(rows).toHaveCount(6);
  await atLargeDefaultFont(page, () => expectSearchLineBesideDetails(page));
});

async function expectPinnedOverRows(page: Page, width: number) {
  const {toolbar, rows} = transactionList(page);
  await wheelPage(page.getByRole('main'), 1500);
  await expect
    .poll(() => pageScroller(page).evaluate((element) => element.scrollTop))
    .toBeGreaterThan(1000);
  const [card, bar] = [await contentBox(page), await boxOf(toolbar)];
  expect(Math.round(bar.y), `${width}px search line pinned`).toBe(
    Math.round(card.top) - UNDER_THE_LID,
  );
  expect((await boxOf(rows.first())).y).toBeLessThan(card.top);
  expect(await coversRows(toolbar), `${width}px rows pass under the search line`).toBe(true);
}

async function expectChipsFit(page: Page, width: number) {
  const {chips} = transactionList(page);
  const main = await boxOf(page.getByRole('main'));
  for (const chip of width < 1000 ? [] : await chips.all()) {
    const box = await boxOf(chip);
    expect(box.x + box.width, `${width}px chip inside the page`).toBeLessThanOrEqual(
      main.x + main.width + 1,
    );
  }
  const categories = chips.filter({hasText: 'Housing and utilities'});
  const spoken = /Housing and utilities, Taxes and /;
  await expect(
    categories.getByRole('button', {
      name: /^Housing and utilities \+\d+, edit category$/,
      description: spoken,
    }),
  ).toBeVisible();
  await expect(categories.getByRole('button', {name: spoken})).toHaveCount(1);
  await expectNoHorizontalOverflow(page);
}

for (const width of [1440, 1000]) {
  test(`keeps the search line pinned over the scrolled rows and the totals beside them, with every filter in force at ${width}px`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    const {search, chips, filters, searchBox, totals, totalsCount, rows, clearAll} =
      await everyFilterInForce(page, bankData);
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${search}`);
    await expect(chips).toHaveCount(10);
    await expect(totalsCount).toHaveText('114 transactions');
    const [field, button] = await Promise.all([boxOf(searchBox), boxOf(filters)]);
    expect(Math.abs(field.y + field.height / 2 - button.y - button.height / 2)).toBeLessThan(1);
    const [lastChip, clear] = await Promise.all([boxOf(chips.last()), boxOf(clearAll)]);
    const [firstChip, line] = await Promise.all([boxOf(chips.first()), boxOf(filters)]);
    const lineOffset = clear.y + clear.height / 2 - firstChip.y - firstChip.height / 2;
    expect(Math.abs(lineOffset), 'Clear all stays on the first line').toBeLessThan(1);
    expect(clear.x).toBeGreaterThan(line.x);
    expect(lastChip.y, 'the chips take more lines').toBeGreaterThan(firstChip.y);
    await expectChipsFit(page, width);
    await expectPinnedOverRows(page, width);
    await expect(totals).toBeInViewport({ratio: 1});

    const target = rows.nth(45).getByRole('button');
    await target.focus();
    await expect(target).toBeInViewport({ratio: 1});
    await rows.first().getByRole('button').focus();
    await expectSearchLineBesideDetails(page);
  });
}

test('worst-case rows with every filter in force fit narrow phones and large text, with every header control and the total whole', async ({
  page,
  bankData,
}) => {
  test.slow();
  const atm = {
    ...worstRows.studio,
    amount: '-1234.56',
    counterpartyName: 'Example ATM',
    category: 'CASH_WITHDRAWAL' as const,
    categoryStatus: 'COMPLETED' as const,
    categoryWaitingUntil: undefined,
  };
  const {bankAccounts} = await seedWorstCase(
    page,
    bankData,
    worstCaseBank({current: [worstRows.studio, worstRows.unconverted, atm]}),
  );
  await matchEveryRowInDateRange(page);
  await page.clock.setFixedTime(TODAY);
  const search = everyFilter(bankAccounts);
  search.set('date', JSON.stringify({from: '2025-01-03'}));
  const {rows, chips, summary} = transactionList(page);
  const openAt = async (width: number) => {
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${search}`);
    await expect(rows).toHaveCount(5);
    await expect(chips).toHaveCount(10);
  };
  const cutOff = () =>
    page
      .getByRole('main')
      .locator('button, input')
      .or(summary)
      .evaluateAll((parts) =>
        parts
          .filter((part) => {
            const box = part.getBoundingClientRect();
            const {paddingLeft, paddingRight} = getComputedStyle(part);
            return (
              !part.closest('[data-filter-chip]') &&
              box.width > 0 &&
              (box.left + parseFloat(paddingLeft) < 0 ||
                box.right - parseFloat(paddingRight) > window.innerWidth ||
                (part.tagName === 'SPAN' && part.scrollWidth > part.clientWidth))
            );
          })
          .map((part) => part.getAttribute('aria-label') ?? part.textContent),
      );
  for (const width of [250, 275, 320, 390]) {
    await openAt(width);
    await expectNoHorizontalOverflow(page);
    expect(await cutOff(), `${width}px`).toEqual([]);
  }
  for (const width of [320, 390]) {
    await openAt(width);
    await atLargeText(page, async () => {
      await expectNoHorizontalOverflow(page);
      expect(await cutOff(), `${width}px at 150% text`).toEqual([]);
    });
  }
  await openAt(275);
  expect(await categoryWhole(transactionRow(page, 'Example ATM').line, 'Cash withdrawal')).toBe(
    true,
  );
});

for (const width of [390, 320]) {
  test(`keeps the search line pinned over the scrolled rows on a phone, with every filter in force at ${width}px`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    const {search, chips, filters, searchBox, summary} = await everyFilterInForce(page, bankData);
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${search}`);
    await expect(chips).toHaveCount(10);
    await expect(summary).toHaveText(/^114 transactions · /);
    const [field, button] = await Promise.all([boxOf(searchBox), boxOf(filters)]);
    expect(Math.abs(field.y + field.height / 2 - button.y - button.height / 2)).toBeLessThan(1);
    expect(button.x + button.width).toBeLessThanOrEqual(width);
    await expectChipsFit(page, width);
    await expectPinnedOverRows(page, width);
  });
}

const placeInLine = (chip: Locator) =>
  chip.evaluate((element) => {
    const [box, line] = [element, element.closest('.chip-line')!].map((one) =>
      one.getBoundingClientRect(),
    );
    return {start: box.left - line.left, end: box.right - line.left, room: line.width};
  });

const isWhole = async (chip: Locator) => {
  const {start, end, room} = await placeInLine(chip);
  return start >= -1 && end <= room + 1;
};

const readsFromItsStart = async (chip: Locator) => {
  const {start, room} = await placeInLine(chip);
  return start >= -1 && start <= room / 2;
};

for (const width of [390, 320])
  test(`on a phone the filters keep one line, where a new, a changed and a focused one come into view and Clear all stays at ${width}px`, async ({
    page,
    bankData,
  }) => {
    const {search, chips, clearAll} = await everyFilterInForce(page, bankData);
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${search}`);
    await expect(chips).toHaveCount(10);
    const clear = await boxOf(clearAll);
    const expectOneLine = async () => {
      const boxes = await Promise.all((await chips.all()).map(boxOf));
      expect(new Set(boxes.map(({y}) => Math.round(y))).size).toBe(1);
      expect(Math.max(...boxes.map(({height}) => height))).toBeLessThan(44);
      expect(layoutShifts([clear], [await boxOf(clearAll)])).toEqual([]);
    };
    await expectOneLine();
    expect(await isWhole(chips.first())).toBe(true);
    expect(await isWhole(chips.last())).toBe(false);

    const removeLast = chips.last().getByRole('button', {name: /^Remove /});
    await removeLast.focus();
    await page.keyboard.press('Shift+Tab');
    await page.keyboard.press('Tab');
    await expect.poll(() => isWhole(removeLast)).toBe(true);
    await expectOneLine();
    await page.keyboard.press('Enter');
    await expect(chips).toHaveCount(9);
    await expect(removeLast).toBeFocused();
    await expect.poll(() => isWhole(removeLast)).toBe(true);

    const layer = filterPanel(page);
    const amount = chips.filter({hasText: '€'});
    await layer.open('Amount');
    await layer.root.getByRole('textbox', {name: 'At least'}).fill('1250.50');
    await layer.root.getByRole('textbox', {name: 'At most'}).fill('12500.50');
    await layer.close();
    await expect(amount).toContainText('€1,250.50 – €12,500.50');
    expect(await textFits(amount.getByText('€'))).toBe(true);
    await expect.poll(() => readsFromItsStart(amount)).toBe(true);
    await expectOneLine();
  });

async function expectFilterRowsFit(page: Page, width: number, {minHeight = 0} = {}) {
  const {root, trigger, facets} = filterPanel(page);
  await trigger.click();
  await animationsSettled(root);
  await expect(facets).toHaveCount(8);
  const layer = await boxOf(root);
  expect(layer.y).toBeGreaterThanOrEqual(0);
  expect(layer.y + layer.height).toBeLessThanOrEqual(900 + 1);
  for (const facet of await facets.all()) {
    const box = await boxOf(facet);
    expect(box.x + box.width, `${width}px filter row`).toBeLessThanOrEqual(
      layer.x + layer.width + 1,
    );
    expect(await outside(facet, 'span, svg'), `${width}px filter row`).toEqual([]);
    expect(box.height, `${width}px filter row height`).toBeGreaterThanOrEqual(minHeight);
  }
  await expectNoHorizontalOverflow(page);
}

const LONG_NAME = 'Householdexpensesandsharedsubscriptionsexample';

async function expectAccountsFitAtLargeText(page: Page, width: number) {
  const {open} = filterPanel(page);
  const layer = await open('Account');
  await atLargeText(page, async () => {
    const accounts = layer.locator('[aria-pressed]');
    await expect(accounts.filter({hasText: LONG_NAME})).toHaveCount(1);
    const layerBox = await boxOf(layer);
    for (const account of await accounts.all()) {
      const box = await boxOf(account);
      expect(box.x + box.width, `${width}px account`).toBeLessThanOrEqual(
        layerBox.x + layerBox.width,
      );
      expect(await outside(account, 'span'), `${width}px account`).toEqual([]);
    }
  });
}

test('a long account name fits on its row in the Account filter at 150% text, at 1440 and 320px', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  await bankData({statementFiles: true, accounts: [{name: LONG_NAME}]});
  await page.clock.setFixedTime(TODAY);
  for (const width of [1440, 320]) {
    await page.setViewportSize({width, height: 900});
    await page.goto('/transactions');
    await expectAccountsFitAtLargeText(page, width);
  }
});

for (const width of [1440, 1000]) {
  test(`with every filter in force, the Filters pop-up fits each filter on its row at ${width}px`, async ({
    page,
    bankData,
  }) => {
    const {search, chips} = await everyFilterInForce(page, bankData);
    await storeTheme(page, 'light');
    await page.setViewportSize({width, height: 900});
    await page.goto(`/transactions?${search}`);
    await expectTheme(page, 'light');
    await expect(chips).toHaveCount(10);
    await expectFilterRowsFit(page, width);
    await page.keyboard.press('Escape');
    await expect(filterPanel(page).root).toBeHidden();
  });
}

for (const {width, theme} of [
  {width: 390, theme: 'light'},
  {width: 320, theme: 'dark'},
] as const) {
  test(`with every filter in force, the Filters sheet fits each filter on a row a finger can hit at ${width}px in ${theme}`, async ({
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
    await expectFilterRowsFit(page, width, {minHeight: 44});
    const {open, root} = filterPanel(page);
    await open('Category');
    const fillOf = (locator: Locator) =>
      locator.evaluate((element) => getComputedStyle(element).backgroundColor);
    expect(await fillOf(root)).not.toBe('rgba(0, 0, 0, 0)');
    expect(await fillOf(root.getByRole('listbox')), `${width}px options on the sheet`).toBe(
      'rgba(0, 0, 0, 0)',
    );
    for (const option of (await root.getByRole('option').all()).slice(0, 4))
      expect((await boxOf(option)).height).toBeGreaterThanOrEqual(44);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Escape');
    await expect(root).toBeHidden();
  });
}
