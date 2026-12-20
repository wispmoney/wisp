import type {Locator, Page} from '@playwright/test';
import type {
  BankTransactionsResponse,
  MerchantGroupsResponse,
  RecurringChange,
  TagSpending,
  TagWithCount,
} from '@wisp/contracts';

import {
  MARKET_ID,
  PHONE_KEY,
  homeHistory,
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
import {expect, test} from '../../fixtures';
import {fulfillJson, mockApi, worstCaseReply} from '../../utils/api-mocks';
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

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

async function openGrouped(page: Page, by: 'merchant' | 'tag', theme: 'light' | 'dark') {
  await page.goto(`/insights?period=2026-10&by=${by}`);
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
      fulfillJson(route, rankingPage(worstRanking, new URL(route.request().url()).searchParams)),
    );
    await mockApi<TagSpending>(page, '**/tags/spending?**', {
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

const insightsData = {
  demo: {
    name: 'demo',
    extreme: 'year',
    history: homeHistory,
    purchases: [
      oneOffPurchase('b1', {
        date: '2026-11-02',
        displayDescription: 'Example Furniture',
        amountInBaseCurrency: '-480.00',
      }),
    ],
    changes: [
      {
        kind: 'PRICE_CHANGE',
        series: seriesLine(PHONE_KEY, 'Example Mobile', '15.00'),
        priceChange: {amount: '2.50', since: '2026-11-03'},
        amount: '15.00',
      },
    ] satisfies RecurringChange[],
    merchants: [
      insightsMerchant(MARKET_ID, 'Example Market', '500.00', 9),
      insightsMerchant(`k_${'e5'.repeat(16)}`, 'Example Landlord', '1200.00', 1),
    ],
  },
  'worst-case': {
    name: 'worst-case',
    extreme: 'month',
    history: worstInsights,
    purchases: FREE_TEXT.map((name, index) =>
      oneOffPurchase(`c${index}`, {
        date: '2026-11-02',
        displayDescription: name,
        category: index % 2 ? 'GIFTS_AND_DONATIONS' : null,
        amountInBaseCurrency: '-123456789.01',
      }),
    ),
    changes: FREE_TEXT.map((name, index): RecurringChange => {
      const series = seriesLine(`c${index}`.repeat(16), name, '1234567.89');
      return index % 2
        ? {kind: 'NEW_SERIES', series, firstDate: '2026-11-03', amount: '1234567.89'}
        : {
            kind: 'PRICE_CHANGE',
            series,
            priceChange: {amount: '-1234567.89', since: '2026-11-03'},
            amount: '1234567.89',
          };
    }),
    merchants: [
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
    ],
  },
};

const SPENDING_VIEWS = [
  {
    view: 'month',
    address: '/insights',
    period: /^Nov(ember)? 2026$/,
    lists: ['One-off purchases', 'Recurring changes'],
  },
  {view: 'year', address: '/insights?period=2026', period: '2026', lists: ['One-off purchases']},
] as const;

const CASH_FLOW_VIEWS = [
  {view: 'month', address: '', month: /^November 2026/},
  {view: 'year', address: '&period=2025', month: /^June 2025/},
] as const;

async function expectPhoneHeading(page: Page, width: number) {
  if (width >= 640) return;
  const title = await boxOf(page.getByRole('heading', {name: 'Insights', exact: true}));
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

async function readLastMonth(months: Locator, month: RegExp, width: number) {
  const {width: section} = await boxOf(months);
  if (section >= 12 * 44) await months.getByRole('link', {name: month}).hover();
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

async function mockInsightsData(page: Page, data: InsightsData) {
  await mockSyntheticHome(page, {history: data.history()});
  await mockPeriodLists(page, {purchases: () => data.purchases, changes: () => data.changes});
  await mockApi<MerchantGroupsResponse>(page, '**/merchants?**', {
    baseCurrency: 'EUR',
    merchants: data.merchants,
    total: data.merchants.length,
  });
  const market = data.merchants[0];
  await worstCaseReply(page, `**/merchants/${MARKET_ID}`, (route) =>
    fulfillJson(route, {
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
      excluded: {missingBaseAmount: 0},
      variants: [],
    }),
  );
  await worstCaseReply(page, `**/merchants/${MARKET_ID}/periods?**`, (route) =>
    fulfillJson(route, {baseCurrency: 'EUR', interval: 'month', periods: []}),
  );
  await mockApi<BankTransactionsResponse>(page, '**/bank-transactions?**', {
    ...monthTransactions('2026-10', 5),
    total: 5,
  });
}

type InsightsData = (typeof insightsData)[keyof typeof insightsData];

async function openInsightsData(
  page: Page,
  data: InsightsData,
  width: number,
  theme: 'light' | 'dark',
) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({width, height: 1000});
  await storeTheme(page, theme);
  await mockInsightsData(page, data);
  const capture = (view: string) =>
    capturePolish(page, `${view}-${data.name}-${theme}-${width}.png`, width >= 768);
  return {errors, capture};
}

for (const data of Object.values(insightsData)) {
  for (const {width, theme} of [
    {width: 1440, theme: 'light'},
    {width: 1440, theme: 'dark'},
    {width: 1024, theme: 'light'},
    {width: 1024, theme: 'dark'},
    {width: 390, theme: 'light'},
    {width: 390, theme: 'dark'},
    {width: 320, theme: 'light'},
    {width: 320, theme: 'dark'},
  ] as const) {
    test.describe(`Insights fits ${data.name} data at ${width}px in ${theme}`, () => {
      test('on the spending tab', async ({page}) => {
        const {errors, capture} = await openInsightsData(page, data, width, theme);
        for (const {view, address, period, lists: names} of SPENDING_VIEWS) {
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
            for (const list of lists)
              expect.soft(await outside(list, 'li span, li svg')).toEqual([]);
          };
          await inside();
          await pickPeriodFits(page, period);
          await atLargeText(page, async () => {
            await expectNoHorizontalOverflow(page);
            await inside();
            await pickPeriodFits(page, period);
          });
        }
        expect(errors).toEqual([]);
      });

      test('on the cash flow tab', async ({page}) => {
        const {errors, capture} = await openInsightsData(page, data, width, theme);
        for (const {view, address, month} of CASH_FLOW_VIEWS) {
          await page.goto(`/insights?tab=cash${address}`);
          const flow = page.getByRole('region', {name: /^Where your money went/});
          const months = page.getByRole('region', {name: 'Left over each month'});
          await expect(flow.getByRole('list', {name: 'Went out'})).toBeVisible();
          await expect(page.getByTestId('balance-line')).toBeVisible();
          await expect(months.locator('[data-cut]')).toHaveCount(Number(view === data.extreme));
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
        }
        expect(errors).toEqual([]);
      });

      test('in a merchant’s details', async ({page}) => {
        const {errors, capture} = await openInsightsData(page, data, width, theme);
        await page.goto(`/insights?merchant=${MARKET_ID}`);
        const details = merchantDetails(page, width);
        await expect(details.getByRole('heading', {name: data.merchants[0].name})).toBeVisible();
        await expectLoaded(details);
        await animationsSettled(details);
        await capture('insights-merchant');
        await expectTheme(page, theme);
        await expectOnCard(details);
        await expectNoHorizontalOverflow(page);
        expect.soft(await brokenAmounts(page)).toEqual([]);
        expect.soft(await outside(details, 'button, a, h2, dd')).toEqual([]);
        expect(errors).toEqual([]);
      });

      test('on a category’s page', async ({page}) => {
        const {errors, capture} = await openInsightsData(page, data, width, theme);
        for (const address of [
          '/insights/categories/HOUSING_AND_UTILITIES',
          '/insights/categories/HOUSING_AND_UTILITIES?period=all',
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
      });
    });
  }
}

for (const width of [1440, 320]) {
  test(`Insights fits one category and no comparison at ${width}px`, async ({page}) => {
    await page.setViewportSize({width, height: 1000});
    await mockSyntheticHome(page, {
      history: homeHistory({
        firstMonth: '2026-11',
        spending: () => ({HOUSING_AND_UTILITIES: 9_876_543}),
      }),
    });
    await page.goto('/insights');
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
