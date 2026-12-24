import type {Locator, Page} from '@playwright/test';
import type {
  BankTransactionsResponse,
  MerchantGroup,
  MerchantGroupsResponse,
  RecurringChange,
  ScopedMerchantGroupPeriods,
  ScopedMerchantRanking,
  ScopedTagSpending,
  TagWithCount,
} from '@wisp/contracts';

import {
  HOME_NOW,
  cashFlowBankData,
  monthsBetween,
  paid,
  standingOutHome,
} from '../../data/home-bank-data.data';
import {
  MARKET_ID,
  mockPeriodLists,
  mockSyntheticHome,
  monthTransactions,
  oneOffPurchase,
  rankingPage,
  seriesLine,
} from '../../data/home-history.data';
import {
  FREE_TEXT,
  HUGE_CHANGE,
  worstInsights,
  worstRanking,
  worstTags,
} from '../../data/home-worst-case.data';
import {reportScope} from '../../data/report-scope.data';
import {withRows} from '../../data/spending-bank-data.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, mockApi, worstCaseReply} from '../../utils/api-mocks';
import {merchantIdOf} from '../../utils/insights';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  brokenAmounts,
  capturePolish,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectOnCard,
  expectPhoneTargets,
  expectTheme,
  outside,
  storeTheme,
} from '../../utils/layout';

test.use({timezoneId: 'Europe/Amsterdam'});

const MOCKED = {storageState: {cookies: [], origins: []}};

async function openGrouped(page: Page, by: 'merchant' | 'tag', theme: 'light' | 'dark') {
  await page.goto(`/trends?period=2026-10&by=${by}`);
  await expectTheme(page, theme);
  const section = page.getByRole('region', {name: `By ${by}`});
  await expect(section.getByRole('listitem')).toHaveCount(10);
  await expectLoaded(page);
  await page.evaluate(() => document.fonts.ready);
  return section;
}

async function expectGroupFits(page: Page, section: Locator, width: number) {
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
  expect.soft(await outside(section, 'h2, [role="radio"], li, li span, svg, svg text')).toEqual([]);
  await expectPhoneTargets(page, width);
}

test.describe('with worst-case data', () => {
  test.use(MOCKED);

  for (const {width, theme} of [
    {width: 1440, theme: 'light'},
    {width: 1024, theme: 'dark'},
    {width: 768, theme: 'light'},
    {width: 390, theme: 'dark'},
    {width: 320, theme: 'light'},
  ] as const) {
    test(`spending by merchant and by tag fits long names and amounts at ${width}px in ${theme}`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 1000});
      await storeTheme(page, theme);
      await mockSyntheticHome(page, {history: worstInsights()});
      await mockApi<TagWithCount[]>(page, '**/tags', worstTags);
      await worstCaseReply(page, '**/merchants/ranking?**', (route) =>
        fulfillJson<ScopedMerchantRanking>(
          route,
          rankingPage(worstRanking, new URL(route.request().url()).searchParams),
        ),
      );
      await mockApi<ScopedTagSpending>(page, '**/tags/spending?**', {
        baseCurrency: 'EUR',
        interval: 'month',
        start: '2026-10-01',
        end: '2026-10-31',
        through: '2026-10-31',
        tagged: '9876543.21',
        tags: worstTags.map(({id, name, color}, index) => ({
          ...{id, name, color, ...HUGE_CHANGE},
          spending: (9_876_543.21 - index * 1000).toFixed(2),
        })),
        unspentTags: [],
        scope: reportScope('2026-10-01', '2026-10-31'),
      });
      for (const by of ['merchant', 'tag'] as const) {
        const section = await openGrouped(page, by, theme);
        await expectGroupFits(page, section, width);
        await capturePolish(section, `by-${by}-${theme}-${width}-100.png`);
        await atLargeText(page, async () => {
          await expectGroupFits(page, section, width);
          await capturePolish(section, `by-${by}-${theme}-${width}-150.png`);
        });
      }
      const tags = page.getByRole('region', {name: 'By tag'});
      await tags.getByRole('button', {name: 'All 12 tags'}).click();
      await expect(tags.getByRole('listitem')).toHaveCount(worstTags.length);
      await expectGroupFits(page, tags, width);
      await atLargeText(page, () => expectGroupFits(page, tags, width));
    });
  }
});

const insightsMerchant = (id: string, name: string, spent: string, count: number) => ({
  id,
  name,
  kind: 'MERCHANT' as const,
  logoUrl: null,
  spent,
  received: '0.00',
  count,
  lastDate: '2026-11-01',
});

const WORST_MERCHANTS = [
  insightsMerchant(
    MARKET_ID,
    'Example Długoszewska-Przykładowa Catering & Events International Holdings',
    '123456789.01',
    1,
  ),
  insightsMerchant(
    `k_${'a7'.repeat(16)}`,
    'ExampleSuperLongMerchantNameWithoutAnySpacesAtAllBV',
    '9876543.21',
    1284,
  ),
  insightsMerchant(`k_${'b8'.repeat(16)}`, 'Jo', '0.01', 1),
  insightsMerchant(`k_${'c9'.repeat(16)}`, 'Example Landlord', '1200.00', 12),
  insightsMerchant(`k_${'d0'.repeat(16)}`, 'Example Market', '500.00', 9),
];

const WORST_CHANGES = FREE_TEXT.map((name, index): RecurringChange => {
  const series = seriesLine(`c${index}`.repeat(16), name, '1234567.89');
  return index % 2
    ? {kind: 'NEW_SERIES', series, firstDate: '2026-11-03', amount: '1234567.89'}
    : {
        kind: 'PRICE_CHANGE',
        series,
        priceChange: {amount: '-1234567.89', since: '2026-11-03'},
        amount: '1234567.89',
      };
});

const WORST_PURCHASES = FREE_TEXT.map((name, index) =>
  oneOffPurchase(`c${index}`, {
    date: '2026-11-02',
    displayDescription: name,
    category: index % 2 ? 'GIFTS_AND_DONATIONS' : null,
    amountInBaseCurrency: '-123456789.01',
  }),
);

const mockMarket = (page: Page, merchant: MerchantGroup) =>
  worstCaseReply(page, `**/merchants/${MARKET_ID}`, (route) =>
    fulfillJson<MerchantGroup>(route, merchant),
  );

async function mockWorstInsights(page: Page) {
  await mockSyntheticHome(page, {history: worstInsights()});
  await mockPeriodLists(page, {purchases: () => WORST_PURCHASES, changes: () => WORST_CHANGES});
  await mockApi<MerchantGroupsResponse>(page, '**/merchants?**', {
    baseCurrency: 'EUR',
    merchants: WORST_MERCHANTS,
    total: WORST_MERCHANTS.length,
  });
  const market = WORST_MERCHANTS[0];
  await mockMarket(page, {
    ...market,
    lastDate: '2026-10-28',
    baseCurrency: 'EUR',
    paid: market.spent,
    refunded: '0.00',
    paymentCount: market.count,
    averagePayment: market.spent,
    firstDate: '2025-01-02',
    firstPaymentDate: '2025-01-02',
    lastPaymentDate: '2026-10-28',
    firstCountedDate: '2025-01-02',
    lastCountedDate: '2026-10-28',
    excluded: {missingBaseAmount: 0, leftOutOrHidden: 0},
    variants: [],
  });
  await worstCaseReply(page, `**/merchants/${MARKET_ID}/periods?**`, (route) =>
    fulfillJson<ScopedMerchantGroupPeriods>(route, {
      baseCurrency: 'EUR',
      interval: 'month',
      periods: [],
      scope: reportScope(null, null),
    }),
  );
  await mockApi<BankTransactionsResponse>(page, '**/bank-transactions?**', {
    ...monthTransactions('2026-10', 5),
    total: 5,
  });
}

const SPENDING_VIEWS = [
  {
    view: 'month',
    address: '/trends',
    period: /^Nov(ember)? 2026$/,
    lists: ['One-off purchases', 'Recurring changes'],
  },
  {view: 'year', address: '/trends?period=2026', period: '2026', lists: ['One-off purchases']},
] as const;

const CASH_FLOW_VIEWS = [
  {view: 'month', address: '', month: /^November 2026/},
  {view: 'year', address: '&period=2025', month: /^June 2025/},
] as const;

async function expectPhoneHeading(page: Page, width: number) {
  if (width >= 640) return;
  const title = await boxOf(page.getByRole('heading', {name: 'Trends', exact: true}));
  const month = await boxOf(page.getByRole('button', {name: /^Previous (month|year)$/}));
  const tabs = page.getByLabel('Show', {exact: true}).getByRole('radio');
  const [spending, cash] = [await boxOf(tabs.first()), await boxOf(tabs.last())];
  expect.soft(month.y).toBeLessThan(title.y + title.height);
  expect.soft(spending.y).toBeGreaterThanOrEqual(month.y + month.height);
  expect.soft(cash.y).toBe(spending.y);
  expect.soft(Math.abs(cash.width - spending.width)).toBeLessThanOrEqual(1);
  expect.soft(spending.width).toBeGreaterThan(width / 3);
}

async function expectFits(page: Page, theme: 'light' | 'dark', width: number) {
  await expectTheme(page, theme);
  await expectLoaded(page);
  await page.evaluate(() => document.fonts.ready);
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
  await expectPhoneTargets(page, width);
}

async function pickPeriodFits(page: Page, period: string | RegExp) {
  await page.getByRole('main').getByRole('button', {name: period}).click();
  const choices = page.getByRole('dialog', {name: 'Choose a month or year'});
  await expect(choices).toBeVisible();
  await expectNoHorizontalOverflow(page);
  expect.soft(await outside(choices, 'button')).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(choices).toHaveCount(0);
}

async function hoverAfresh(target: Locator) {
  await target.page().mouse.move(0, 0);
  await target.hover();
}

async function readLastMonth(months: Locator, month: RegExp, width: number) {
  const {width: section} = await boxOf(months);
  if (section >= 12 * 44) await hoverAfresh(months.getByRole('link', {name: month}));
  else await months.getByRole('slider').press('End');
  const read = await boxOf(months.getByText(/^(\w+ \d{4})( · so far)?Left over/));
  expect.soft(read.x).toBeGreaterThanOrEqual(0);
  expect.soft(read.x + read.width).toBeLessThanOrEqual(width);
}

const merchantDetails = (page: Page, width: number) =>
  width >= 1024
    ? page.getByRole('complementary', {name: 'Merchant'})
    : page.getByRole('dialog', {name: 'Merchant'});

async function expectFitsAtLargeTextUnlessNarrowest(page: Page, width: number) {
  if (width > 320) await expectNoHorizontalOverflow(page);
}

async function expectCategoryDetailsPlaced(page: Page, spending: Locator, width: number) {
  const main = await boxOf(spending);
  const side = await boxOf(page.getByRole('complementary', {name: 'Category details'}));
  if (width >= 1280) expect(side.x).toBeGreaterThan(main.x + main.width);
  else expect(side.y).toBeGreaterThan(main.y + main.height);
}

type Layout = {name: string; extreme: 'month' | 'year'; width: number; theme: 'light' | 'dark'};

async function openLayout(page: Page, {name, width, theme}: Layout) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({width, height: 1000});
  await storeTheme(page, theme);
  const capture = (view: string) =>
    capturePolish(page, `${view}-${name}-${theme}-${width}.png`, width >= 768);
  return {errors, capture};
}

async function expectSpendingTabFits(
  page: Page,
  layout: Layout,
  {view, address, period, lists: names}: (typeof SPENDING_VIEWS)[number],
) {
  const {width, theme} = layout;
  const {errors, capture} = await openLayout(page, layout);
  await page.goto(address);
  const categories = page.getByRole('region', {name: 'By category'});
  await expect(categories.getByRole('listitem').first()).toBeVisible();
  const lists = names.map((name) => page.getByRole('region', {name}));
  for (const list of lists) await expect(list.getByRole('listitem').first()).toBeVisible();
  const purchase = lists[0].getByRole('link').first();
  expect.soft((await boxOf(purchase)).height).toBe(60);
  expect.soft((await boxOf(purchase.getByTestId('merchant-logo-tile'))).height).toBe(36);
  await expectFits(page, theme, width);
  await capture(`insights-spending-${view}`);
  await expectPhoneHeading(page, width);
  const inside = async () => {
    expect.soft(await outside(categories, 'li, li span, svg, svg text')).toEqual([]);
    for (const list of lists) expect.soft(await outside(list, 'li span, li svg')).toEqual([]);
  };
  await inside();
  await pickPeriodFits(page, period);
  await atLargeText(page, async () => {
    await expectNoHorizontalOverflow(page);
    await inside();
    await pickPeriodFits(page, period);
  });
  expect(errors).toEqual([]);
}

async function expectCashFlowTabFits(
  page: Page,
  layout: Layout,
  {view, address, month}: (typeof CASH_FLOW_VIEWS)[number],
) {
  const {width, theme, extreme} = layout;
  const {errors, capture} = await openLayout(page, layout);
  await page.goto(`/trends?tab=cash${address}`);
  const flow = page.getByRole('region', {name: /^Where your money went/});
  const months = page.getByRole('region', {name: 'Left over each month'});
  await expect(flow.getByRole('list', {name: 'Went out'})).toBeVisible();
  await expect(page.getByTestId('balance-line')).toBeVisible();
  await expect(months.locator('[data-cut]')).toHaveCount(Number(view === extreme));
  await expectFits(page, theme, width);
  await capture(`insights-cash-flow-${view}`);
  const inside = async () => {
    await readLastMonth(months, month, width);
    expect.soft(await outside(months, 'li, li span')).toEqual([]);
    expect.soft(await outside(flow, 'h2, p, li, li span')).toEqual([]);
    await page.keyboard.press('Escape');
  };
  await inside();
  await atLargeText(page, async () => {
    await expectNoHorizontalOverflow(page);
    expect.soft(await brokenAmounts(page)).toEqual([]);
    await inside();
  });
  expect(errors).toEqual([]);
}

async function expectMerchantFits(page: Page, layout: Layout, id: string, merchant: string) {
  const {width, theme} = layout;
  const {errors, capture} = await openLayout(page, layout);
  await page.goto(`/trends?merchant=${id}`);
  const details = merchantDetails(page, width);
  await expect(details.getByRole('heading', {name: merchant})).toBeVisible();
  await expectLoaded(details);
  await animationsSettled(details);
  await capture('insights-merchant');
  await expectTheme(page, theme);
  await expectOnCard(details);
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
  expect.soft(await outside(details, 'button, a, h2, dd')).toEqual([]);
  expect(errors).toEqual([]);
}

async function expectCategoryPageFits(page: Page, layout: Layout) {
  const {width} = layout;
  const {errors, capture} = await openLayout(page, layout);
  for (const address of [
    '/trends/categories/HOUSING_AND_UTILITIES',
    '/trends/categories/HOUSING_AND_UTILITIES?period=all',
  ]) {
    await page.goto(address);
    const spending = page.getByRole('region', {name: 'Spending'});
    const merchants = page.getByRole('region', {name: 'Top merchants'});
    const transactions = page.getByRole('region', {name: 'Transactions'});
    await expect(spending.getByRole('list', {name: /^Spent per/})).toBeVisible();
    await expect(merchants.getByRole('button', {name: /Example/}).first()).toBeVisible();
    await expect(transactions.getByRole('listitem').first()).toBeVisible();
    await expectLoaded(page);
    await capture(`insights-category-${address.split('=')[1] ?? '12m'}`);
    await expectNoHorizontalOverflow(page);
    expect.soft(await brokenAmounts(page)).toEqual([]);
    await expectPhoneTargets(page, width);
    expect.soft(await outside(spending, 'dd, li, span')).toEqual([]);
    await atLargeText(page, async () => {
      await expectFitsAtLargeTextUnlessNarrowest(page, width);
      expect.soft(await outside(spending, 'dd, li, span')).toEqual([]);
    });
    expect.soft(await outside(merchants, 'button, span')).toEqual([]);
    const rowHeights = await transactions
      .getByRole('listitem')
      .evaluateAll((rows) => rows.map((row) => row.clientHeight));
    expect.soft([...new Set(rowHeights)]).toEqual([60]);
    const tiles = await transactions
      .getByTestId('merchant-logo-tile')
      .evaluateAll((all) => all.map((tile) => (tile as HTMLElement).offsetHeight));
    expect.soft([...new Set(tiles)]).toEqual([36]);
    await expectCategoryDetailsPlaced(page, spending, width);
  }
  expect(errors).toEqual([]);
}

const INSIGHTS_LAYOUTS = [
  {width: 1440, theme: 'light'},
  {width: 1440, theme: 'dark'},
  {width: 1024, theme: 'light'},
  {width: 1024, theme: 'dark'},
  {width: 390, theme: 'light'},
  {width: 390, theme: 'dark'},
  {width: 320, theme: 'light'},
  {width: 320, theme: 'dark'},
] as const;

const streaming = (bookingDate: string, amount: string) =>
  paid(bookingDate, amount, 'Example Streaming', 'ENTERTAINMENT');

const demoInsights = () =>
  withRows(
    standingOutHome(),
    ...monthsBetween('2026-04', '2026-10').map((month) => streaming(`${month}-03`, '-9.99')),
    streaming('2026-11-03', '-12.99'),
  );

for (const {width, theme} of INSIGHTS_LAYOUTS) {
  test.describe(`Trends fits demo data at ${width}px in ${theme}`, () => {
    const layout: Layout = {name: 'demo', extreme: 'year', width, theme};

    test.beforeEach(async ({page, bankData}) => {
      await bankData(demoInsights());
      await page.clock.setFixedTime(HOME_NOW);
    });

    for (const spending of SPENDING_VIEWS)
      test(`on the spending tab for a ${spending.view}`, ({page}) =>
        expectSpendingTabFits(page, layout, spending));

    for (const cashFlow of CASH_FLOW_VIEWS)
      test(`on the cash flow tab for a ${cashFlow.view}`, ({page}) =>
        expectCashFlowTabFits(page, layout, cashFlow));

    test('in a merchant’s details', async ({page}) => {
      const market = await merchantIdOf(page, 'Example Market');
      await expectMerchantFits(page, layout, market, 'Example Market');
    });

    test('on a category’s page', ({page}) => expectCategoryPageFits(page, layout));
  });

  test.describe(`Trends fits worst-case data at ${width}px in ${theme}`, () => {
    test.use(MOCKED);
    const layout: Layout = {name: 'worst-case', extreme: 'month', width, theme};

    test.beforeEach(({page}) => mockWorstInsights(page));

    for (const spending of SPENDING_VIEWS)
      test(`on the spending tab for a ${spending.view}`, ({page}) =>
        expectSpendingTabFits(page, layout, spending));

    for (const cashFlow of CASH_FLOW_VIEWS)
      test(`on the cash flow tab for a ${cashFlow.view}`, ({page}) =>
        expectCashFlowTabFits(page, layout, cashFlow));

    test('in a merchant’s details', ({page}) =>
      expectMerchantFits(page, layout, MARKET_ID, WORST_MERCHANTS[0].name));

    test('on a category’s page', ({page}) => expectCategoryPageFits(page, layout));
  });
}

for (const width of [1440, 320]) {
  test(`Trends fits one category and no comparison at ${width}px`, async ({page, bankData}) => {
    await page.setViewportSize({width, height: 1000});
    await bankData(
      cashFlowBankData({
        firstMonth: '2026-11',
        spending: () => ({HOUSING_AND_UTILITIES: 9_876_543}),
      }),
    );
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/trends');
    const categories = page.getByRole('region', {name: 'By category'});
    await expect(categories.getByRole('listitem')).toHaveCount(1);
    await expect(categories.getByRole('listitem')).toContainText('100%');
    const fits = async () => {
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      expect.soft(await outside(categories, 'li, li span, svg, svg text')).toEqual([]);
    };
    await fits();
    await atLargeText(page, fits);
  });
}

const brokenWords = (text: Locator) =>
  text.evaluate((element) => {
    const node = element.firstChild!;
    return [...node.textContent!.matchAll(/\p{L}+/gu)]
      .filter(({0: word, index}) => {
        const range = document.createRange();
        range.setStart(node, index);
        range.setEnd(node, index + word.length);
        return range.getClientRects().length > 1;
      })
      .map(([word]) => word);
  });

const HUGE = '123456789.01';
const LAST_DATE = '2026-10-28';

const withoutCountedPayment = (counted: number, figures: Partial<MerchantGroup>) => {
  const [{name}] = WORST_MERCHANTS;
  const merchant: MerchantGroup = {
    ...insightsMerchant(MARKET_ID, name, '0.00', 12345),
    lastDate: LAST_DATE,
    baseCurrency: 'EUR',
    paid: '0.00',
    refunded: '0.00',
    paymentCount: 0,
    averagePayment: null,
    firstDate: '2025-09-02',
    firstPaymentDate: null,
    lastPaymentDate: null,
    firstCountedDate: counted > 0 ? '2025-10-02' : null,
    lastCountedDate: counted > 0 ? LAST_DATE : null,
    excluded: {missingBaseAmount: 0, leftOutOrHidden: 0},
    variants: [],
    ...figures,
  };
  const {count, spent, received} = merchant;
  return {
    ...merchant,
    excluded: {missingBaseAmount: 0, leftOutOrHidden: count - counted},
    variants: FREE_TEXT.map((text) => ({
      ...{key: text, name: text, spent, received, count, counted, lastDate: LAST_DATE},
    })),
  };
};

const WORST_HEADLINES = [
  {
    what: 'a few payments in no total',
    merchant: withoutCountedPayment(0, {count: 12}),
    headline: '12 payments',
    caption: 'Not in totals · since Sep 2025',
    facts: [],
  },
  {
    what: 'many payments in no total',
    merchant: withoutCountedPayment(0, {}),
    headline: '12,345 payments',
    caption: 'Not in totals · since Sep 2025',
    facts: [],
  },
  {
    what: 'a refund and no payment in totals',
    merchant: withoutCountedPayment(1, {spent: `-${HUGE}`, refunded: HUGE}),
    headline: '+€123,456,789.01',
    caption: 'Refunded since Oct 2025',
    facts: ['12,344 transactions'],
  },
  {
    what: 'income partly in totals',
    merchant: withoutCountedPayment(11111, {received: HUGE}),
    headline: '+€123,456,789.01',
    caption: 'Received across 11,111 payments since Oct 2025',
    facts: ['2 Oct 2025', '28 Oct 2026', '1,234 transactions'],
  },
];

test.describe('a merchant without a counted payment', () => {
  test.use(MOCKED);

  for (const width of [1440, 320]) {
    for (const {what, merchant, headline, caption, facts} of WORST_HEADLINES)
      test(`with ${what} fits at ${width}px`, async ({page}) => {
        await page.setViewportSize({width, height: 1000});
        await mockWorstInsights(page);
        await mockMarket(page, merchant);
        await page.goto(`/trends?merchant=${MARKET_ID}`);
        const details = merchantDetails(page, width);
        const header = details.locator('header').first();
        await expect(header).toHaveText(`Merchant${headline}${merchant.name}${caption}`);
        await expect(details.getByRole('definition')).toHaveText(facts);
        await details.getByRole('button', {name: / names on your statements$/}).click();
        await expect(details.getByText(/ payments · last 28 Oct$/)).toHaveCount(FREE_TEXT.length);
        await expectLoaded(details);
        await animationsSettled(details);
        await capturePolish(details, `${what}-${width}-100.png`);
        const fits = async () => {
          await expectNoHorizontalOverflow(page);
          expect.soft(await brokenWords(header.getByText(headline, {exact: true}))).toEqual([]);
          expect.soft(await outside(details, 'button, a, h2, header p, dd, li span')).toEqual([]);
        };
        await fits();
        expect.soft(await brokenAmounts(page)).toEqual([]);
        await atLargeText(page, async () => {
          await fits();
          await capturePolish(details, `${what}-${width}-150.png`);
        });
      });

    test(`with no facts and one statement name keeps the panel’s gap above its transactions at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 1000});
      await mockWorstInsights(page);
      await mockMarket(page, {...withoutCountedPayment(0, {}), variants: []});
      await page.goto(`/trends?merchant=${MARKET_ID}`);
      const details = merchantDetails(page, width);
      const header = details.locator('header').first();
      const transactions = details.getByRole('region', {name: 'Transactions'});
      await expect(transactions.getByRole('listitem').first()).toBeVisible();
      await animationsSettled(details);
      const [above, below] = await Promise.all([boxOf(header), boxOf(transactions)]);
      expect(below.y - above.y - above.height).toBeCloseTo(20, 1);
    });
  }
});
