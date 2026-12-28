import type {Locator, Page} from '@playwright/test';
import type {
  BankTransactionsResponse,
  MerchantGroup,
  ScopedBankBalanceTrend,
  ScopedMerchantGroupPeriods,
  ScopedMerchantGroupsResponse,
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
  mockSyntheticHome,
  monthTransactions,
  rankingPage,
} from '../../data/home-history.data';
import {
  FREE_TEXT,
  HUGE_CHANGE,
  worstConnections,
  worstRanking,
  worstTags,
  worstTrends,
} from '../../data/home-worst-case.data';
import {reportScope} from '../../data/report-scope.data';
import {withRows} from '../../data/spending-bank-data.data';
import {expect, merchantPanel, test} from '../../fixtures';
import {
  fulfillJson,
  mockApi,
  mockBankConnections,
  rateLimited,
  worstCaseReply,
} from '../../utils/api-mocks';
import {brokenWords} from '../../utils/broken-words';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  brokenAmounts,
  capturePolish,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectPhoneTargets,
  expectTheme,
  outside,
  storeTheme,
} from '../../utils/layout';
import {categorySpent, chosenAddress, merchantIdOf, shownPeriod} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const MOCKED = {storageState: {cookies: [], origins: []}};

async function openGrouped(page: Page, by: 'merchant' | 'tag', theme: 'light' | 'dark') {
  await page.goto(`/trends?period=2026-10-01&by=${by}`);
  await expectTheme(page, theme);
  const section = page.getByRole('region', {name: `By ${by}`});
  await expect(section.getByRole('listitem')).not.toHaveCount(0);
  await expectLoaded(page);
  await page.evaluate(() => document.fonts.ready);
  return section;
}

const crowdedTags = (section: Locator) =>
  section.getByRole('listitem').evaluateAll((rows) =>
    rows.flatMap((row) => {
      const label = row.querySelector('[data-tag-label]')?.getBoundingClientRect();
      if (!label) return [];
      const amount = row.querySelector('[data-value]')!.getBoundingClientRect();
      const {top, bottom} = row.getBoundingClientRect();
      const isInItsRow = label.top > top + 2 && label.bottom < bottom - 2;
      const isClearOfTheAmount = label.right <= amount.left || label.bottom <= amount.top;
      return isInItsRow && isClearOfTheAmount ? [] : [row.textContent];
    }),
  );

async function expectGroupFits(page: Page, section: Locator, width: number) {
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
  expect
    .soft(await outside(section, 'h2, [role="tab"], li, li span:not([data-text]), svg'))
    .toEqual([]);
  expect.soft(await crowdedTags(section)).toEqual([]);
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
      await mockSyntheticHome(page, {history: worstTrends()});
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
    });
  }
});

const trendsMerchant = (id: string, name: string, spent: string, count: number) => ({
  id,
  name,
  kind: 'MERCHANT' as const,
  logoUrl: null,
  mainCategory: 'GROCERIES' as const,
  spent,
  received: '0.00',
  count,
  lastDate: '2026-11-01',
});

const WORST_MERCHANTS = [
  trendsMerchant(
    MARKET_ID,
    'Example Długoszewska-Przykładowa Catering & Events International Holdings',
    '123456789.01',
    1,
  ),
  trendsMerchant(
    `k_${'a7'.repeat(16)}`,
    'ExampleSuperLongMerchantNameWithoutAnySpacesAtAllBV',
    '9876543.21',
    1284,
  ),
  trendsMerchant(`k_${'b8'.repeat(16)}`, 'Jo', '0.01', 1),
  trendsMerchant(`k_${'c9'.repeat(16)}`, 'Example Landlord', '1200.00', 12),
  trendsMerchant(`k_${'d0'.repeat(16)}`, 'Example Market', '500.00', 9),
  ...Array.from({length: 9}, (_, index) =>
    trendsMerchant(
      `k_${`e${index}`.repeat(16)}`,
      index % 2 ? 'ExampleSuperLongMerchantNameWithoutAnySpacesAtAllBV' : FREE_TEXT[index % 8],
      '98765432.10',
      12345,
    ),
  ),
];

const mockMarket = (page: Page, merchant: MerchantGroup) =>
  worstCaseReply(page, `**/merchants/${MARKET_ID}`, (route) =>
    fulfillJson<MerchantGroup>(route, merchant),
  );

async function mockWorstTrends(page: Page) {
  await mockSyntheticHome(page, {history: worstTrends()});
  await worstCaseReply(page, '**/merchants?**', (route) => {
    const limit = Number(new URL(route.request().url()).searchParams.get('limit'));
    return fulfillJson<ScopedMerchantGroupsResponse>(route, {
      baseCurrency: 'EUR',
      merchants: WORST_MERCHANTS.slice(0, limit),
      total: WORST_MERCHANTS.length,
      totalWithSpending: WORST_MERCHANTS.length,
      scope: reportScope(null, null),
    });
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

const WORST_BALANCES = [
  {currency: 'IDR', balance: '98765432.10', ownBalance: '1987654321098.76'},
  {currency: 'EUR', balance: '-48123456.78', ownBalance: '-48123456.78'},
  {currency: 'CHF', balance: null, ownBalance: '48123456.78'},
] as const;

async function mockWorstBalances(page: Page) {
  const [connection] = worstConnections();
  const bankAccounts = WORST_BALANCES.map(({currency}, index) => ({
    ...connection.bankAccounts[index],
    currency,
  }));
  await mockBankConnections(page, [{...connection, bankAccounts}]);
  const accounts = WORST_BALANCES.map(({balance, ownBalance}, index) => ({
    id: bankAccounts[index].id,
    balance,
    ownBalance,
    unknown: false,
  }));
  await worstCaseReply(page, '**/bank-transactions/balance-trend?**', (route) =>
    fulfillJson<ScopedBankBalanceTrend>(route, {
      baseCurrency: 'EUR',
      interval: 'month',
      periods: monthsBetween('2025-01', '2025-12').map((month) => ({
        start: `${month}-01`,
        end: `${month}-28`,
        complete: true,
        total: '50641975.32',
        unknownBalances: 0,
        accounts,
      })),
      scope: reportScope(
        '2025-01-01',
        '2025-12-31',
        bankAccounts.map(({id}) => id),
      ),
    }),
  );
}

const SPENDING_VIEWS = [
  {
    view: 'month',
    address: '/trends',
  },
  {
    view: 'year',
    address: '/trends?interval=year&period=2026-01-01',
  },
] as const;

const OTHER_VIEWS = [
  {view: 'income', address: '&period=2026-10-01', rows: 'From whom'},
  {view: 'income', address: '&interval=year&period=2026-01-01', rows: 'From whom'},
  {view: 'left-over', address: '', rows: 'In and out'},
  {view: 'left-over', address: '&period=2026-10-01', rows: 'In and out'},
  {view: 'balance', address: '&interval=year&period=2025-01-01', rows: 'By account'},
] as const;

async function expectPhoneHeading(page: Page, width: number) {
  if (width >= 640) return;
  const month = await boxOf(page.getByRole('button', {name: /^Previous (month|year|period)$/}));
  const tabs = page.getByRole('tablist', {name: 'Show'}).getByRole('tab');
  const [spending, balance] = [await boxOf(tabs.first()), await boxOf(tabs.last())];
  expect.soft(spending.y).toBeGreaterThanOrEqual(month.y + month.height);
  expect.soft(balance.y).toBe(spending.y);
  expect.soft(Math.abs(balance.width - spending.width)).toBeLessThanOrEqual(1);
  expect.soft(spending.width).toBeGreaterThan(width / 5);
}

async function expectOneTitleLine(page: Page) {
  const title = await boxOf(page.getByRole('heading', {level: 1, name: 'Trends'}));
  const previous = await boxOf(page.getByRole('button', {name: /^Previous /}));
  expect.soft(previous.x).toBeGreaterThanOrEqual(title.x + title.width);
  expect.soft(previous.y).toBeCloseTo(title.y, 0);
}

async function expectPeriodControlsFit(page: Page, width: number) {
  const controls = page
    .getByRole('main')
    .getByRole('button', {name: /^(Previous (month|year|period)|Period, |Next |Accounts, )/});
  await expect(controls).toHaveCount(4);
  const boxes = await Promise.all((await controls.all()).map(boxOf));
  const ends = boxes.map((box) => box.x + box.width);
  expect.soft(boxes[0].x).toBeGreaterThanOrEqual(0);
  expect.soft(ends[3]).toBeLessThanOrEqual(width);
  for (const [index, box] of boxes.slice(1).entries())
    expect.soft(box.x).toBeGreaterThanOrEqual(ends[index]);
  for (const box of boxes)
    expect.soft(box.y + box.height / 2).toBeCloseTo(boxes[0].y + boxes[0].height / 2, 0);
  expect.soft(await outside(controls.nth(1), 'span, svg')).toEqual([]);
}

async function expectFits(page: Page, theme: 'light' | 'dark', width: number) {
  await expectTheme(page, theme);
  await expectLoaded(page);
  await page.evaluate(() => document.fonts.ready);
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
  await expectPhoneTargets(page, width);
}

async function pickPeriodFits(page: Page) {
  await page.getByRole('button', {name: /^Period, /}).click();
  const choices = page.getByRole('dialog', {name: 'Period'});
  await expect(choices).toBeVisible();
  await expectNoHorizontalOverflow(page);
  expect.soft(await outside(choices, 'button')).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(choices).toHaveCount(0);
}

const panelBox = (page: Page) => page.getByRole('group', {name: 'Merchant', exact: true});

async function expectMerchantsPlaced(merchants: Locator, transactions: Locator, width: number) {
  const [top, list] = [await boxOf(merchants), await boxOf(transactions)];
  if (width >= 1000) expect(top.x).toBeGreaterThan(list.x + list.width);
  else expect(list.y).toBeGreaterThan(top.y + top.height);
}

type Layout = {name: string; width: number; theme: 'light' | 'dark'};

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
  {view, address}: {view: string; address: string},
) {
  const {width, theme} = layout;
  const {errors, capture} = await openLayout(page, layout);
  await page.goto(address);
  const categories = page.getByRole('region', {name: 'By category'});
  await expect(categories.getByRole('listitem').first()).toBeVisible();
  await expectFits(page, theme, width);
  await capture(`trends-spending-${view}`);
  await expectPhoneHeading(page, width);
  await expectPeriodControlsFit(page, width);
  const inside = async () => {
    expect.soft(await outside(categories, 'li, li span:not([data-text]), svg')).toEqual([]);
  };
  await inside();
  await pickPeriodFits(page);
  await atLargeText(page, async () => {
    await expectNoHorizontalOverflow(page);
    await expectPeriodControlsFit(page, width);
    await inside();
    await pickPeriodFits(page);
  });
  expect(errors).toEqual([]);
}

const namesOverMarks = (rows: Locator) =>
  rows.getByRole('listitem').evaluateAll((items) =>
    items.flatMap((item) => {
      const mark = item.querySelector('[aria-hidden="true"]:not(i, svg)');
      const name = document.createRange();
      name.selectNodeContents(mark!.nextElementSibling!);
      const overlap = mark!.getBoundingClientRect().right - name.getBoundingClientRect().left;
      return overlap > 0 ? [`${name.toString()}: ${overlap} px`] : [];
    }),
  );

async function expectViewsFit(
  page: Page,
  layout: Layout,
  views: readonly (typeof OTHER_VIEWS)[number][] = OTHER_VIEWS,
) {
  const {width, theme} = layout;
  const {errors, capture} = await openLayout(page, layout);
  for (const [index, {view, address, rows}] of views.entries()) {
    await page.goto(`/trends?view=${view}${address}`);
    const breakdown = page.getByRole('region', {name: rows});
    await expect(breakdown.getByRole('listitem').first()).toBeVisible();
    await expectFits(page, theme, width);
    await expectPhoneHeading(page, width);
    await capture(`trends-${view}-${index}`);
    const inside = async () => {
      expect.soft(await outside(breakdown, 'li, li span:not([data-text]), svg')).toEqual([]);
      expect.soft(await namesOverMarks(breakdown)).toEqual([]);
    };
    await inside();
    await atLargeText(page, async () => {
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      await inside();
    });
  }
  expect(errors).toEqual([]);
}

async function expectMerchantFits(page: Page, layout: Layout, id: string, merchant: string) {
  const {theme} = layout;
  const {errors, capture} = await openLayout(page, layout);
  await page.goto(`/trends?merchant=${id}`);
  const {root, name} = merchantPanel(page);
  await expect(name(merchant)).toBeVisible();
  await expectLoaded(root);
  await animationsSettled(root);
  await capture('trends-merchant');
  await expectTheme(page, theme);
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
  expect.soft(await outside(panelBox(page), 'button, a, h3, dd')).toEqual([]);
  expect(errors).toEqual([]);
}

async function expectCategoryPageFits(page: Page, layout: Layout) {
  const {width} = layout;
  const {errors, capture} = await openLayout(page, layout);
  for (const address of [
    '/trends/categories/HOUSING_AND_UTILITIES',
    '/trends/categories/HOUSING_AND_UTILITIES?span=all',
  ]) {
    await page.goto(address);
    const spending = page.getByRole('region', {name: 'Spending'});
    const merchants = page.getByRole('region', {name: 'Top merchants'});
    const transactions = page.getByRole('region', {name: 'Transactions'});
    await expect(categorySpent(page).bars).toBeVisible();
    await expect(merchants.getByRole('link', {name: /Example/}).first()).toBeVisible();
    await expect(transactions.getByRole('listitem').first()).toBeVisible();
    await expectLoaded(page);
    await capture(`trends-category-${address.split('=')[1] ?? '12m'}`);
    await expectNoHorizontalOverflow(page);
    expect.soft(await brokenAmounts(page)).toEqual([]);
    await expectPhoneTargets(page, width);
    const inside = async () => {
      expect.soft(await outside(spending, 'p, a span, button span, [role=slider]')).toEqual([]);
      expect.soft(await outside(merchants, 'li, li span:not([data-text]), svg')).toEqual([]);
      expect.soft(await outside(transactions, 'li, li svg')).toEqual([]);
    };
    await inside();
    const titleRow = page.getByTestId('page-title-row').filter({visible: true});
    const main = await boxOf(spending);
    const title = await boxOf(titleRow);
    expect
      .soft(title.x + title.width)
      .toBeLessThanOrEqual(width < 1000 ? width : main.x + main.width);
    await atLargeText(page, async () => {
      await expectNoHorizontalOverflow(page);
      await inside();
      expect.soft(await brokenWords(page.getByRole('heading'))).toEqual([]);
    });
    const rowHeights = await transactions
      .getByRole('listitem')
      .evaluateAll((rows) => rows.map((row) => row.clientHeight));
    expect.soft([...new Set(rowHeights)]).toEqual([width < 1000 ? 64 : 51]);
    const tiles = await transactions
      .getByTestId('merchant-logo-tile')
      .evaluateAll((all) => all.map((tile) => (tile as HTMLElement).offsetHeight));
    expect.soft([...new Set(tiles)]).toEqual([width < 1000 ? 39 : 32]);
    await expectMerchantsPlaced(merchants, transactions, width);
  }
  expect(errors).toEqual([]);
}

async function expectAllMerchantsFit(page: Page, layout: Layout) {
  const {errors, capture} = await openLayout(page, layout);
  let failing = true;
  await rateLimited(page, /\/merchants\?.*limit=50/, {when: () => failing});
  await page.goto('/trends/categories/HOUSING_AND_UTILITIES');
  const merchants = page.getByRole('region', {name: 'Top merchants'});
  const line = merchants.getByRole('button');
  const rows = merchants.getByRole('listitem');
  const fits = async () => {
    await expectNoHorizontalOverflow(page);
    expect.soft(await brokenAmounts(page)).toEqual([]);
    expect
      .soft(await outside(merchants, 'li, li span:not([data-text]), svg, button span'))
      .toEqual([]);
  };
  const fitsAtBothSizes = async (state: string) => {
    await capture(`trends-category-merchants-${state}`);
    await fits();
    await expectPhoneTargets(page, layout.width);
    await atLargeText(page, fits);
  };
  await expect(line).toHaveAccessibleName(`All ${WORST_MERCHANTS.length} merchants`);
  await expectLoaded(page);
  await fitsAtBothSizes('closed');
  await line.click();
  await expect(line).toHaveAccessibleName("Couldn't load them. Try again");
  await fitsAtBothSizes('failed');
  failing = false;
  await line.click();
  await expect(rows).toHaveCount(WORST_MERCHANTS.length);
  await fitsAtBothSizes('open');
  expect(errors).toEqual([]);
}

const TRENDS_LAYOUTS = [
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

const demoTrends = () =>
  withRows(
    standingOutHome(),
    ...monthsBetween('2026-04', '2026-10').map((month) => streaming(`${month}-03`, '-9.99')),
    streaming('2026-11-03', '-12.99'),
  );

for (const {width, theme} of TRENDS_LAYOUTS) {
  test.describe(`Trends fits demo data at ${width}px in ${theme}`, () => {
    test.use({hasTouch: width < 640});
    const layout: Layout = {name: 'demo', width, theme};

    test.beforeEach(async ({page, bankData}) => {
      await bankData(demoTrends());
      await page.clock.setFixedTime(HOME_NOW);
    });

    for (const spending of SPENDING_VIEWS)
      test(`on the spending tab for a ${spending.view}`, ({page}) =>
        expectSpendingTabFits(page, layout, spending));

    test('as income, left over and balance', ({page}) => expectViewsFit(page, layout));

    test('on the spending tab for the days with the longest name, of chosen accounts with long names', async ({
      page,
      bankData,
    }) => {
      const {bankAccounts} = await bankData({
        accounts: ['Joint Household', 'Long-Term Savings'].map((name) => ({
          alias: `Example ${name} Current Account for Shared Everyday Expenses`,
          transactionsFetchedThrough: '2026-11-05',
          transactions: [
            paid('2025-12-01', '-900.00', 'Example Sofas', 'SHOPPING'),
            paid('2026-08-14', '-1234567.89', 'Example Shipyard', 'SHOPPING'),
          ],
        })),
      });
      const chosen = chosenAddress(bankAccounts.map(({id}) => id));
      await expectSpendingTabFits(page, layout, {
        view: 'custom',
        address: `/trends?interval=custom&period=2025-09-28&to=2026-09-28&${chosen}`,
      });
      await expect(shownPeriod(page, '28 Sep 2025 – 28 Sep 2026')).toBeVisible();
    });

    test('in a merchant’s details', async ({page}) => {
      const market = await merchantIdOf(page, 'Example Market');
      await expectMerchantFits(page, layout, market, 'Example Market');
    });

    test('on a category’s page', ({page}) => expectCategoryPageFits(page, layout));
  });

  test.describe(`Trends fits worst-case data at ${width}px in ${theme}`, () => {
    test.use({...MOCKED, hasTouch: width < 640});
    const layout: Layout = {name: 'worst-case', width, theme};

    test.beforeEach(({page}) => mockWorstTrends(page));

    for (const spending of SPENDING_VIEWS)
      test(`on the spending tab for a ${spending.view}`, ({page}) =>
        expectSpendingTabFits(page, layout, spending));

    test('as income, left over and balance', ({page}) => expectViewsFit(page, layout));

    test('as the balance of accounts with long names, in other currencies, some without a rate', async ({
      page,
    }) => {
      await mockWorstBalances(page);
      await expectViewsFit(
        page,
        {...layout, name: 'worst-balances'},
        OTHER_VIEWS.filter(({view}) => view === 'balance'),
      );
      await expect(page.getByRole('region', {name: 'By account'})).toContainText('€98,765,432.10');
    });

    test('in a merchant’s details', ({page}) =>
      expectMerchantFits(page, layout, MARKET_ID, WORST_MERCHANTS[0].name));

    test('on a category’s page', ({page}) => expectCategoryPageFits(page, layout));

    test('on a category’s page with all its merchants closed, failed and open', ({page}) =>
      expectAllMerchantsFit(page, layout));
  });
}

test("on a phone, Trends' title and controls share one line of the same height for every period, and at large text the controls go below it together", async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 320, height: 800});
  await bankData(cashFlowBankData({firstMonth: '2026-11'}));
  await page.clock.setFixedTime(HOME_NOW);
  const heights: number[][] = [];
  for (const [address, name] of [
    ['', 'Nov 2026'],
    ['?period=2025-12-25&interval=custom&to=2026-01-24', '25 Dec –\n24 Jan 2026'],
    ['?period=2024-09-28&interval=custom&to=2025-09-28', "28 Sep '24 –\n28 Sep '25"],
  ]) {
    await page.goto(`/trends${address}`);
    const period = page.getByRole('button', {name: /^Period, /});
    await expect.soft(period).toContainText(name);
    await expectOneTitleLine(page);
    await expectPeriodControlsFit(page, 320);
    const row = page.getByTestId('page-title-row').filter({visible: true});
    const height = [(await boxOf(row)).height];
    await atLargeText(page, async () => {
      await expectPeriodControlsFit(page, 320);
      height.push((await boxOf(row)).height);
    });
    heights.push(height);
  }
  expect(heights).toEqual([heights[0], heights[0], heights[0]]);
  expect(heights[0][1]).toBeGreaterThan(heights[0][0] * 1.5);
});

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

const HUGE = '123456789.01';
const LAST_DATE = '2026-10-28';

const withoutCountedPayment = (counted: number, figures: Partial<MerchantGroup>) => {
  const [{name}] = WORST_MERCHANTS;
  const merchant: MerchantGroup = {
    ...trendsMerchant(MARKET_ID, name, '0.00', 12345),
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
    facts: ['Not in totals12,344 transactions'],
  },
  {
    what: 'income partly in totals',
    merchant: withoutCountedPayment(11111, {received: HUGE}),
    headline: '+€123,456,789.01',
    caption: 'Received across 11,111 payments since Oct 2025',
    facts: [
      'First payment2 Oct 2025',
      'Latest payment28 Oct 2026',
      'Not in totals1,234 transactions',
    ],
  },
];

test.describe('a merchant without a counted payment', () => {
  test.use(MOCKED);

  for (const width of [1440, 320]) {
    for (const {what, merchant, headline, caption, facts} of WORST_HEADLINES)
      test(`with ${what} fits at ${width}px`, async ({page}) => {
        await page.setViewportSize({width, height: 1000});
        await mockWorstTrends(page);
        await mockMarket(page, merchant);
        await page.goto(`/trends?merchant=${MARKET_ID}`);
        const details = merchantPanel(page);
        await expect(details.total).toHaveText(headline);
        await expect(details.caption).toHaveText(caption);
        await expect(details.facts).toHaveText(facts);
        await details.foldNames.click();
        await expect(details.names.getByText(/ payments · last 28 Oct$/)).toHaveCount(
          FREE_TEXT.length,
        );
        await expectLoaded(details.root);
        await animationsSettled(details.root);
        await capturePolish(details.root, `${what}-${width}-100.png`);
        const fits = async () => {
          await expectNoHorizontalOverflow(page);
          expect
            .soft(await brokenWords(details.total.getByText(headline, {exact: true}).last()))
            .toEqual([]);
          expect
            .soft(await outside(panelBox(page), 'button, a, h3, p, dt, dd, li span'))
            .toEqual([]);
        };
        await fits();
        expect.soft(await brokenAmounts(page)).toEqual([]);
        await atLargeText(page, async () => {
          await fits();
          await capturePolish(details.root, `${what}-${width}-150.png`);
        });
      });
  }
});
