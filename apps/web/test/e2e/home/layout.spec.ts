import type {Locator, Page} from '@playwright/test';
import {
  type BankConnection,
  type ImportReminderList,
  type RecurringChange,
  type StandsOut,
  type StandsOutItem,
  TAG_COLORS,
  TAG_NAME_MAX_LENGTH,
  type TagSpending,
  type TagWithCount,
} from '@wisp/contracts';
import {mkdir} from 'node:fs/promises';
import {join} from 'node:path';

import {createAccount} from '../../data/account.data';
import {
  BONUS_SOURCE,
  HOME_CONNECTION,
  HOME_NOW,
  HOME_REVIEW_COUNTS,
  MARKET_ID,
  PHONE_KEY,
  RENT_KEY,
  USUAL_SPENDING,
  homeHistory,
  homeRecurring,
  homeStandsOut,
  mockPeriodLists,
  mockSyntheticHome,
  monthTransactions,
  oneOffPurchase,
  rankedMerchant,
  rankingPage,
  seriesLine,
} from '../../data/home-history.data';
import {API_URL, expect, test} from '../../fixtures';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  brokenAmounts,
  contentCard,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectOnCard,
  expectPanelBesideCard,
  expectTheme,
  storeTheme,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';

const layouts = [
  {width: 1440, theme: 'light'},
  {width: 1440, theme: 'dark'},
  {width: 1280, theme: 'light'},
  {width: 1024, theme: 'dark'},
  {width: 768, theme: 'light'},
  {width: 430, theme: 'dark'},
  {width: 390, theme: 'light'},
  {width: 390, theme: 'dark'},
  {width: 360, theme: 'light'},
  {width: 320, theme: 'light'},
  {width: 320, theme: 'dark'},
] as const;

const LONG_SOURCE = 'Example International Holdings Netherlands B.V. Payroll Department';
const SCALE = 1000;
const FIRST_MONTH = '2007-01';

function worstCase() {
  const spending = (month: string): Record<string, number> => {
    const base: Record<string, number> =
      month === '2026-11' ? {HOUSING_AND_UTILITIES: 1200} : {...USUAL_SPENDING};
    if (month === '2026-03') base.TRAVEL = 1500;
    if (month === '2025-09') Object.assign(base, {SHOPPING: 2600, HEALTH: 900});
    return Object.fromEntries(Object.entries(base).map(([key, value]) => [key, value * SCALE]));
  };
  const income = (month: string): Record<string, number> => {
    if (month === '2026-11') return {};
    const sources: Record<string, number> = {[LONG_SOURCE]: 2900 * SCALE};
    for (let index = 1; index <= 39; index++) sources[`Example Source ${index}`] = index * 10;
    if (month === '2025-06') sources[BONUS_SOURCE] = 4000 * SCALE;
    return sources;
  };
  const history = homeHistory({spending, income, firstMonth: FIRST_MONTH});
  // A refund bigger than the month's spending so far, booked on the 1st, keeps this month below zero, and no data
  // covers the 2nd and 3rd.
  const paceOf = history.paceOf;
  history.paceOf = (asOf) => {
    const pace = paceOf(asOf);
    const refund = 1_500_000;
    return {
      ...pace,
      uncovered: [{from: 2, to: 3}],
      daily: pace.daily.map((day) => ({
        ...day,
        spending: day.day === 1 ? (Number(day.spending) - refund).toFixed(2) : day.spending,
        cumulative: (Number(day.cumulative) - refund).toFixed(2),
      })),
    };
  };
  return history;
}

const worstConnections = (): BankConnection[] => [
  {
    ...HOME_CONNECTION,
    status: 'EXPIRED',
    syncStatus: 'EXPIRED',
    lastSuccessfulSyncAt: '2025-09-28T11:00:00.000Z',
    aspspName: 'Example Cooperative Savings and Loan Association of the Netherlands',
    bankAccounts: Array.from({length: 6}, (_, index) => ({
      ...HOME_CONNECTION.bankAccounts[0],
      id: `00000000-0000-4000-8000-0000000000b${index}`,
      name: `Example Joint Household Account With A Very Long Name Number ${index + 1}`,
      currentBalanceAmount: '48123456.78',
      currentBalanceInBaseCurrency: '48123456.78',
    })),
  },
  {
    ...HOME_CONNECTION,
    id: '00000000-0000-4000-8000-0000000000c2',
    consentValidUntil: new Date(HOME_NOW.getTime() + 6 * 24 * 60 * 60 * 1000).toISOString(),
    aspspName: 'Example Cooperative Savings and Loan Association of Luxembourg',
    bankAccounts: [],
  },
];

const LONG_PAYEE = 'Example Municipal Water, Waste and Energy Services Cooperative Netherlands';

async function mockWorstHome(page: Page) {
  await mockJson(
    page,
    '**/accounts/me',
    createAccount({
      name: 'Maximiliaan-Bartholomeus Wiśniewska-Kowalczyk',
      email: 'owner@example.com',
    }),
  );
  const accounts = worstConnections()[0].bankAccounts;
  // Two accounts with long names wait for a statement imported 4,000 days ago.
  await mockJson(page, `${API_URL}/bank-imports`, {imports: [], mapper: false});
  await mockJson(page, `${API_URL}/import-reminders`, {
    reminders: accounts.map(({id}, index) => ({
      bankAccountId: id,
      lastImportedAt: index < 2 ? '2015-11-23T10:00:00.000Z' : '2026-11-01T10:00:00.000Z',
      outOfDate: index < 2,
      day: null,
      paused: false,
      nextEmailDate: null,
    })),
  } satisfies ImportReminderList);
  const recurring = homeRecurring();
  const long = <T extends {name: string; typicalAmount: string}>(series: T) => ({
    ...series,
    name: LONG_PAYEE,
    typicalAmount: '48123.45',
  });
  // One late bill and nine due, each with a long name and a large amount.
  const bill = recurring.expenses.series[2];
  recurring.expenses.series = Array.from({length: 10}, (_, index) =>
    long({
      ...bill,
      key: `${index}`.padStart(32, 'f'),
      currency: index === 2 ? 'RON' : 'EUR',
      amountKind: index === 3 ? 'VARIABLE' : 'FIXED',
      thisMonth: {
        paid: [],
        due: [
          {date: `2026-11-${String(4 + index).padStart(2, '0')}`, amount: null, late: index === 0},
        ],
      },
    }),
  );
  await page.route('**/recurring-series?**', (route) => fulfillJson(route, recurring));
  // A line of each kind with long names and large amounts; the category has the longest label.
  const standsOut = homeStandsOut();
  await mockJson(page, '**/bank-transactions/stands-out?**', {
    ...standsOut,
    items: standsOut.items.map((item): StandsOutItem => {
      if ('category' in item)
        return {
          ...item,
          category: 'HOUSING_AND_UTILITIES',
          spending: '48123456.78',
          usual: '1234567.89',
        };
      if (item.kind === 'ONE_OFF')
        return {
          ...item,
          transaction: {
            ...item.transaction,
            displayDescription: LONG_PAYEE,
            amountInBaseCurrency: '-48123456.78',
            category: 'HOUSING_AND_UTILITIES',
          },
        };
      const series = {
        ...item.series,
        name: LONG_PAYEE,
        currency: 'RON',
        latestAmount: '48123.45',
        typicalAmount: '48123.45',
      };
      return item.kind === 'PRICE_RISE'
        ? {
            ...item,
            series,
            priceChange: {...item.priceChange, amount: '12345.67'},
            amount: '48123.45',
          }
        : {...item, series};
    }),
  } satisfies StandsOut);
  await page.route('**/bank-transactions?**', (route) => {
    if (new URL(route.request().url()).searchParams.has('filter[date][from]'))
      return route.fallback();
    const newest = monthTransactions('2026-11', 20);
    return fulfillJson(route, {
      ...newest,
      total: 48_210,
      transactions: newest.transactions.map((transaction) => ({
        ...transaction,
        displayDescription: LONG_PAYEE,
        description: LONG_PAYEE,
        amount: '-48123456.78',
        amountInBaseCurrency: '-48123456.78',
      })),
    });
  });
}

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

/** Counting the room an `::after` adds around a control inside a sentence. */
const smallTargets = (page: Page, selector: string) =>
  page.evaluate(
    (root) =>
      Array.from(document.querySelectorAll<HTMLElement>(`${root} a, ${root} button`))
        .filter((element) => element.offsetParent !== null)
        .filter((element) => {
          const box = element.getBoundingClientRect();
          const after = getComputedStyle(element, '::after');
          const around = after.content !== 'none' && after.position === 'absolute';
          const size = (own: number, added: string) =>
            Math.max(own, around ? parseFloat(added) || 0 : 0);
          return size(box.height, after.height) < 43.5 || size(box.width, after.width) < 43.5;
        })
        .map((element) => element.getAttribute('aria-label') ?? element.textContent?.trim()),
    selector,
  );

/** Home's sections from top to bottom. */
const homeSections = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('region')
    .evaluateAll((all) => all.map((section) => section.getAttribute('aria-label')));

for (const [name, history, connections] of [
  ['demo', homeHistory, () => [HOME_CONNECTION]],
  ['worst-case', worstCase, worstConnections],
] as const) {
  for (const {width, theme} of layouts) {
    test(`Home fits ${name} data at ${width}px in ${theme}`, async ({page, homePage}) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setViewportSize({width, height: 1000});
      await storeTheme(page, theme);
      await mockSyntheticHome(page, {
        history: history(),
        connections: connections(),
        reviewCounts:
          name === 'worst-case'
            ? {
                ...HOME_REVIEW_COUNTS,
                uncategorized: 1284,
                waiting: 52840,
                waitingUntil: '2027-10-28',
                waitingLast: '2027-11-30',
              }
            : undefined,
      });
      await mockJson(page, '**/bank-transactions/stands-out?**', homeStandsOut());
      if (name === 'worst-case') await mockWorstHome(page);
      await page.goto('/');
      await expectTheme(page, theme);
      await expect(homePage.paceFigure).toBeVisible();
      await expectLoaded(page);
      await page.evaluate(() => document.fonts.ready);
      const capture = async (view: string) => {
        if (!process.env.HOME_POLISH_CAPTURE_DIR) return;
        await mkdir(process.env.HOME_POLISH_CAPTURE_DIR, {recursive: true});
        await page.screenshot({
          path: join(process.env.HOME_POLISH_CAPTURE_DIR, `${view}-${name}-${theme}-${width}.png`),
          // A phone's tab bar is in its place only on one screen.
          fullPage: view !== 'month' && width >= 640,
        });
      };
      await capture('home');
      await expectNoHorizontalOverflow(page);
      expect
        .soft(await homeSections(page))
        .toEqual([
          'This month',
          'Needs you',
          'Stands out this month',
          'Coming up',
          'Latest transactions',
        ]);
      const broken = async () => ({
        amounts: await brokenAmounts(page),
        outside: await outside(page.getByRole('main'), 'a, button, li, h2, svg'),
      });
      expect.soft(await broken()).toEqual({amounts: [], outside: []});
      const latest = homePage.section('Latest transactions').getByRole('link').nth(1);
      expect.soft((await boxOf(latest)).height).toBe(60);
      expect.soft((await boxOf(latest.getByTestId('merchant-logo-tile'))).height).toBe(36);
      const oneOff = homePage
        .section('Stands out this month')
        .getByRole('link', {name: /^One-off purchase/});
      expect.soft((await boxOf(oneOff.getByTestId('merchant-logo-tile'))).height).toBe(36);
      if (name === 'demo' && (width === 1440 || width === 390))
        expect.soft((await boxOf(oneOff)).height).toBe(60);
      // At 150% text Home still fits, with every amount whole.
      if (name === 'worst-case' && [1440, 1024, 768, 390, 320].includes(width))
        await atLargeText(page, async () => {
          await capture('home-large-text');
          await expectNoHorizontalOverflow(page);
          expect.soft(await broken(), '150% text').toEqual({amounts: [], outside: []});
        });
      expect.soft((await boxOf(page.getByRole('heading', {level: 1}))).height).toBeLessThan(30);
      if (name === 'worst-case') {
        const needs = homePage.section('Needs you');
        await expect(needs.getByTestId('need-title')).toHaveText([
          'Reconnect Example Cooperative Savings and Loan Association of the Netherlands',
          'Reconnect Example Cooperative Savings and Loan Association of Luxembourg',
          'Import your Example Joint Household Account With A Very Long Name Number 1 statement',
          'Import your Example Joint Household Account With A Very Long Name Number 2 statement',
          '1,284 uncategorized transactions',
          '52,840 transactions will be categorized from 28 Oct 2027',
          'Set an import reminder',
        ]);
        await expect(homePage.section('Coming up').getByRole('listitem')).toHaveCount(6);
        await expect(homePage.section('Stands out this month').getByRole('listitem')).toHaveCount(
          4,
        );
        await expect(homePage.monthBand.getByTestId('pace-run')).toHaveCount(2);
        // Moved to either end, the line's reading stays on the screen.
        await homePage.paceLine.focus();
        for (const key of ['Home', 'End']) {
          await homePage.paceLine.press(key);
          await expect(homePage.monthBand.getByTestId('pace-reading')).toBeVisible();
          await expectNoHorizontalOverflow(page);
          const reading = await boxOf(homePage.monthBand.getByTestId('pace-reading'));
          expect.soft(reading.x).toBeGreaterThanOrEqual(0);
          expect.soft(reading.y).toBeGreaterThanOrEqual(0);
          expect.soft(reading.x + reading.width).toBeLessThanOrEqual(width);
        }
      }
      if (width < 640) expect.soft(await smallTargets(page, 'main')).toEqual([]);

      expect(errors).toEqual([]);
    });
  }
}

for (const {height, pinned} of [
  {height: 800, pinned: true},
  {height: 600, pinned: false},
])
  test(`in a desktop window ${height}px tall the title ${pinned ? 'and the month stay' : 'alone stays'} on screen while Home scrolls`, async ({
    page,
    homePage,
  }) => {
    await page.setViewportSize({width: 1280, height});
    await mockSyntheticHome(page, {history: worstCase(), connections: worstConnections()});
    await mockWorstHome(page);
    await page.goto('/');
    await expect(homePage.paceLine).toBeVisible();
    await expectLoaded(page);
    const title = page.getByRole('heading', {level: 1});
    const needs = homePage.section('Needs you');
    const before = await boxOf(needs);

    await homePage.section('Latest transactions').getByRole('link').last().focus();
    await expect.poll(async () => (await boxOf(needs)).y).toBeLessThan(before.y - 200);
    await expect(title).toBeInViewport({ratio: 1});
    // One hairline, under the lowest pinned row.
    const [line, none] = [await themeColour(page, 'border'), 'rgba(0, 0, 0, 0)'];
    await expect(page.getByTestId('page-title-row')).toHaveCSS(
      'border-bottom-color',
      pinned ? none : line,
    );
    await expect(homePage.monthBand).toHaveCSS('border-bottom-color', pinned ? line : none);
    if (!pinned) {
      await expect(homePage.paceLine).not.toBeInViewport();
      return;
    }
    await expect(homePage.paceLine).toBeInViewport({ratio: 1});
    // Going back up with the keyboard, the pinned month covers no focused row.
    const action = needs.getByRole('button', {name: 'Reconnect'}).first();
    await action.focus();
    const band = await boxOf(homePage.monthBand);
    await expect
      .poll(async () => (await boxOf(action)).y)
      .toBeGreaterThanOrEqual(band.y + band.height);
  });

test('text actions and Load more buttons share one style on a category, a merchant and Recurring, as do their transaction lists’ headings', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page, {transactionsPerMonth: 45});

  const style = (action: Locator) =>
    action.evaluate((element: HTMLElement) => {
      const css = getComputedStyle(element);
      return {
        font: `${css.fontSize} ${css.fontWeight}`,
        color: css.color,
        padding: css.padding,
        // Layout height, unaffected by a dialog's opening zoom.
        height: element.offsetHeight,
      };
    });
  const heading = (title: Locator) =>
    title.evaluate((element: HTMLElement) => {
      const css = getComputedStyle(element);
      return `${css.fontSize}/${css.lineHeight} ${css.fontWeight} ${css.color}`;
    });
  const styles = [];
  await page.goto('/insights/categories/SHOPPING?period=2026-03');
  const transactions = page.getByRole('region', {name: 'Transactions'});
  styles.push(await style(transactions.getByRole('link', {name: 'Open in Transactions'})));
  const headings = [await heading(transactions.getByRole('heading', {name: 'Transactions'}))];
  const loadMores = [await style(transactions.getByRole('button', {name: 'Load more'}))];

  await page.route(`**/merchants/${MARKET_ID}`, (route) =>
    fulfillJson(route, {
      id: MARKET_ID,
      name: 'Example Market',
      kind: 'MERCHANT',
      logoUrl: null,
      spent: '500.00',
      received: '0.00',
      count: 45,
      lastDate: '2026-10-28',
      baseCurrency: 'EUR',
      paid: '500.00',
      refunded: '0.00',
      paymentCount: 45,
      averagePayment: '11.11',
      firstDate: '2025-01-02',
      firstPaymentDate: '2025-01-02',
      lastPaymentDate: '2026-10-28',
      excluded: {missingBaseAmount: 0},
      variants: [],
    }),
  );
  await page.route(`**/merchants/${MARKET_ID}/periods?**`, (route) =>
    fulfillJson(route, {baseCurrency: 'EUR', interval: 'month', periods: []}),
  );
  await page.route('**/bank-transactions?**', (route) =>
    fulfillJson(route, {...monthTransactions('2026-10', 20), total: 45}),
  );
  await page.goto(`/insights?merchant=${MARKET_ID}`);
  const merchant = page.getByRole('complementary', {name: 'Merchant'});
  styles.push(await style(merchant.getByRole('link', {name: 'Open in Transactions'})));
  loadMores.push(await style(merchant.getByRole('button', {name: 'Load more'})));
  headings.push(await heading(merchant.getByRole('heading', {name: '45 transactions'})));
  await page.goto(`/recurring?series=${RENT_KEY}`);
  const recurring = page.getByRole('region', {name: 'Recurring payment details'});
  styles.push(
    await style(
      recurring.getByRole('region', {name: 'Payments'}).getByRole('link', {name: 'All 45'}),
    ),
  );
  headings.push(
    await heading(
      recurring.getByRole('region', {name: 'Payments'}).getByRole('heading', {name: 'Payments'}),
    ),
  );

  expect(styles[0]).toMatchObject({font: '13px 400', height: 28});
  for (const item of styles) expect(item).toEqual(styles[0]);
  for (const item of loadMores) expect(item).toEqual(loadMores[0]);
  for (const item of headings) expect(item).toEqual(headings[0]);
});

const shellData = {
  demo: {
    account: createAccount({email: 'owner@example.com'}),
    uncategorized: 3,
    connections: [HOME_CONNECTION],
    bankProblem: false,
  },
  'worst-case': {
    account: createAccount({
      name: 'Aleksandra Wiśniewska-Kowalczyk von Hohenberg-Ostrowska',
      email: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
    }),
    uncategorized: 1284,
    bankProblem: true,
    connections: [
      {...HOME_CONNECTION, status: 'EXPIRED' as const, syncStatus: 'EXPIRED' as const},
      {
        ...HOME_CONNECTION,
        id: '00000000-0000-4000-8000-0000000000e2',
        status: 'EXPIRED' as const,
        syncStatus: 'EXPIRED' as const,
      },
    ],
  },
};

const outside = (root: Locator, selector: string) =>
  root.evaluate((element, inner) => {
    const box = element.getBoundingClientRect();
    return Array.from(element.querySelectorAll<HTMLElement>(inner))
      .filter((child) => child.getClientRects().length > 0)
      .filter((child) => {
        const rect = child.getBoundingClientRect();
        return rect.left < box.left - 0.5 || rect.right > box.right + 0.5;
      })
      .map((child) => child.getAttribute('aria-label') ?? child.textContent?.trim());
  }, selector);

for (const [name, data] of Object.entries(shellData)) {
  for (const {width, theme} of [
    {width: 1440, theme: 'light'},
    {width: 1440, theme: 'dark'},
    {width: 390, theme: 'light'},
    {width: 390, theme: 'dark'},
    {width: 320, theme: 'light'},
    {width: 320, theme: 'dark'},
  ] as const) {
    test(`the shell fits ${name} data at ${width}px in ${theme}`, async ({page}) => {
      await page.setViewportSize({width, height: 900});
      await storeTheme(page, theme);
      await mockSyntheticHome(page, {
        connections: data.connections,
        reviewCounts: {...HOME_REVIEW_COUNTS, uncategorized: data.uncategorized},
      });
      await mockJson(page, '**/accounts/me', data.account);
      await page.goto('/insights');
      await expectTheme(page, theme);
      await expect(page.getByRole('heading', {name: 'Insights', level: 1})).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      if (process.env.HOME_POLISH_CAPTURE_DIR) {
        await mkdir(process.env.HOME_POLISH_CAPTURE_DIR, {recursive: true});
        await page.screenshot({
          path: join(process.env.HOME_POLISH_CAPTURE_DIR, `shell-${name}-${theme}-${width}.png`),
        });
      }
      const badgeText = data.uncategorized > 99 ? '99+' : String(data.uncategorized);
      await expect(page.getByText(badgeText, {exact: true}).locator('visible=true')).toBeVisible();
      await expectNoHorizontalOverflow(page);
      const title = await boxOf(page.getByRole('heading', {level: 1}));

      if (width >= 768) {
        const sidebar = page.locator('[data-sidebar="sidebar"]');
        const edge = await boxOf(sidebar.locator('xpath=..'));
        expect({x: edge.x, height: edge.height}).toEqual({x: 0, height: 900});
        // The content card starts at the sidebar's edge; the title sits 24px inside its hairline.
        const card = await boxOf(contentCard(page));
        expect(card.x).toBe(edge.x + edge.width);
        expect(title.x).toBe(card.x + 1 + 24);
        expect.soft(await outside(sidebar, 'a, button, span')).toEqual([]);
        await expect(sidebar.getByText(data.account.email)).toHaveCount(0);
        const settings = await boxOf(sidebar.getByRole('link', {name: 'Settings'}));
        expect(settings).toMatchObject({x: edge.x + 10, height: 32});
        expect(settings.y + settings.height).toBe(900 - 12);
        const transactions = sidebar.getByRole('link', {name: /^Transactions, /});
        const badge = await boxOf(transactions.getByText(badgeText, {exact: true}));
        const row = await boxOf(transactions);
        expect.soft(badge.x + badge.width).toBeLessThanOrEqual(row.x + row.width);
        if (data.bankProblem)
          await expect(sidebar.getByRole('link', {name: /^Accounts, /}).locator('i')).toBeVisible();
      } else {
        const header = await boxOf(page.getByTestId('app-phone-header'));
        const tabs = page.getByTestId('app-tab-bar');
        const bar = await boxOf(tabs);
        expect({x: header.x, width: header.width}).toEqual({x: 0, width});
        expect({x: bar.x, width: bar.width}).toEqual({x: 0, width});
        expect(title.x).toBe(16);
        expect.soft(await smallTargets(page, '[data-testid="app-phone-header"]')).toEqual([]);
        expect.soft(await smallTargets(page, '[data-testid="app-tab-bar"]')).toEqual([]);
        for (const label of [/^Transactions, /, ...(data.bankProblem ? [/^Accounts, /] : [])]) {
          const tab = tabs.getByRole('link', {name: label});
          expect.soft(await outside(tab, 'span, i'), String(label)).toEqual([]);
        }
        expect.soft((await boxOf(tabs.getByText(badgeText, {exact: true}))).height).toBe(18);
      }
    });
  }
}

const FIRST_TRANSACTION = monthTransactions('2026-10', 1).transactions[0];
const panels = [
  {
    path: `/transactions?transactionId=${FIRST_TRANSACTION.id}`,
    rail: 'Transaction details',
    phone: 'bank-transaction-inspector',
  },
  {path: `/recurring?series=${RENT_KEY}`, rail: 'Recurring payment', phone: null},
];

for (const width of [1440, 1024, 390, 320]) {
  test(`an open details panel sits beside the content card, which keeps its scrollbar in reach, at ${width}px`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await mockSyntheticHome(page, {transactionsPerMonth: 45});
    await page.route(`**/bank-transactions/${FIRST_TRANSACTION.id}`, (route) =>
      fulfillJson(route, FIRST_TRANSACTION),
    );
    for (const {path, rail, phone} of panels) {
      await page.goto(path);
      if (width >= 1024) {
        await expectPanelBesideCard(page, page.getByRole('complementary', {name: rail}), path);
      } else if (phone) {
        await expect(page.getByTestId(phone)).toBeVisible();
      } else {
        await expect(page.getByRole('dialog')).toBeVisible();
      }
      await expectNoHorizontalOverflow(page);
    }
  });
}

function worstInsights() {
  const base = worstCase();
  const extra = [
    'HOME_IMPROVEMENT',
    'EATING_OUT',
    'PERSONAL_CARE',
    'EDUCATION',
    'GIFTS_AND_DONATIONS',
    'FEES',
    'INSURANCE',
    'TAXES_AND_GOVERNMENT',
    'LOANS_AND_DEBT',
    'SERVICES',
    'CASH_WITHDRAWAL',
    'UNCATEGORIZED',
  ];
  const amountsOf = (periods: typeof base.breakdown.month.category, month: string) =>
    Object.fromEntries(
      (periods.find((period) => period.start.startsWith(month))?.parts ?? []).map((part) => [
        part.key,
        Number(part.amount),
      ]),
    );
  return homeHistory({
    spending: (month) => {
      const amounts = amountsOf(base.breakdown.month.category, month);
      extra.forEach((key, index) => (amounts[key] = (index + 1) * 7 * SCALE));
      amounts.ENTERTAINMENT = -15;
      return amounts;
    },
    income: (month) => amountsOf(base.breakdown.month.source, month),
    sourceLabels: Object.fromEntries(
      base.breakdown.month.source[0].parts.map((part) => [part.key, part.label]),
    ),
    firstMonth: FIRST_MONTH,
  });
}

/** Long, unbreakable and non-Latin names, as a bank or an owner can write them. */
const FREE_TEXT = [
  'W'.repeat(40),
  'Shared with flatmates, split every month',
  'Renovation of the kitchen and bathroom 2026',
  'Überweisungen für die Ferienwohnung',
  '日本旅行と東京での出張費用',
  'مشتريات منزلية',
  'Work expenses to claim back',
  'Lisbon',
];
const HUGE_CHANGE = {isNew: false, usual: '1234567.89', previous: '1234567.89', lastYear: null};

const worstRanking = Array.from({length: 1214}, (_, index) =>
  rankedMerchant(
    `k_${String(index + 1).padStart(32, '0')}`,
    index % 3 === 0 ? FREE_TEXT[index % 8].repeat(3) : FREE_TEXT[index % 8],
    (9_876_543.21 - index * 1000).toFixed(2),
    HUGE_CHANGE,
  ),
);
const worstTags: TagWithCount[] = Array.from({length: 12}, (_, index) => ({
  id: `00000000-0000-4000-8000-00000000f${String(index).padStart(3, '0')}`,
  name: FREE_TEXT[index % 8].slice(0, TAG_NAME_MAX_LENGTH),
  color: TAG_COLORS[index % TAG_COLORS.length],
  transactionCount: 99_999 - index,
}));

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
    await mockJson(page, '**/tags', worstTags);
    await page.route('**/merchants/ranking?**', (route) =>
      fulfillJson(route, rankingPage(worstRanking, new URL(route.request().url()).searchParams)),
    );
    await mockJson(page, '**/tags/spending?**', {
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
    } satisfies TagSpending);
    for (const by of ['merchant', 'tag'] as const) {
      await page.goto(`/insights?period=2026-10&by=${by}`);
      await expectTheme(page, theme);
      const section = page.getByRole('region', {name: `By ${by}`});
      await expect(section.getByRole('listitem')).toHaveCount(10);
      await expectLoaded(page);
      await page.evaluate(() => document.fonts.ready);
      const fits = async () => {
        await expectNoHorizontalOverflow(page);
        expect.soft(await brokenAmounts(page)).toEqual([]);
        expect
          .soft(await outside(section, 'h2, [role="radio"], li, li span, svg, svg text'))
          .toEqual([]);
        if (width < 640) expect.soft(await smallTargets(page, 'main')).toEqual([]);
      };
      const capture = async (text: number) => {
        if (!process.env.HOME_POLISH_CAPTURE_DIR) return;
        await mkdir(process.env.HOME_POLISH_CAPTURE_DIR, {recursive: true});
        await section.screenshot({
          path: join(process.env.HOME_POLISH_CAPTURE_DIR, `by-${by}-${theme}-${width}-${text}.png`),
        });
      };
      await fits();
      await capture(100);
      await atLargeText(page, async () => {
        await fits();
        await capture(150);
      });
      if (by === 'merchant') continue;
      await section.getByRole('button', {name: 'All 12 tags'}).click();
      await expect(section.getByRole('listitem')).toHaveCount(worstTags.length);
      await fits();
      await atLargeText(page, fits);
    }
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

for (const [name, data] of Object.entries(insightsData)) {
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
    test(`Insights fits ${name} data at ${width}px in ${theme}`, async ({page}) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setViewportSize({width, height: 1000});
      await storeTheme(page, theme);
      await mockSyntheticHome(page, {history: data.history()});
      await mockPeriodLists(page, {purchases: () => data.purchases, changes: () => data.changes});
      await page.route('**/merchants?**', (route) =>
        fulfillJson(route, {
          baseCurrency: 'EUR',
          merchants: data.merchants,
          total: data.merchants.length,
        }),
      );
      const market = data.merchants[0];
      await page.route(`**/merchants/${MARKET_ID}`, (route) =>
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
      await page.route(`**/merchants/${MARKET_ID}/periods?**`, (route) =>
        fulfillJson(route, {baseCurrency: 'EUR', interval: 'month', periods: []}),
      );
      await page.route('**/bank-transactions?**', (route) =>
        fulfillJson(route, {...monthTransactions('2026-10', 5), total: 5}),
      );
      const capture = async (view: string) => {
        if (!process.env.HOME_POLISH_CAPTURE_DIR) return;
        await mkdir(process.env.HOME_POLISH_CAPTURE_DIR, {recursive: true});
        await page.screenshot({
          path: join(process.env.HOME_POLISH_CAPTURE_DIR, `${view}-${name}-${theme}-${width}.png`),
          fullPage: width >= 768,
        });
      };
      const fits = async () => {
        await expectTheme(page, theme);
        await expectLoaded(page);
        await page.evaluate(() => document.fonts.ready);
        await expectNoHorizontalOverflow(page);
        expect.soft(await brokenAmounts(page)).toEqual([]);
        if (width < 640) expect.soft(await smallTargets(page, 'main')).toEqual([]);
      };

      for (const [view, address] of [
        ['month', '/insights'],
        ['year', '/insights?period=2026'],
      ]) {
        await page.goto(address);
        const categories = page.getByRole('region', {name: 'By category'});
        await expect(categories.getByRole('listitem').first()).toBeVisible();
        const lists = [page.getByRole('region', {name: 'One-off purchases'})];
        if (view === 'month') lists.push(page.getByRole('region', {name: 'Recurring changes'}));
        for (const list of lists) await expect(list.getByRole('listitem').first()).toBeVisible();
        const purchase = lists[0].getByRole('link').first();
        expect.soft((await boxOf(purchase)).height).toBe(60);
        expect.soft((await boxOf(purchase.getByTestId('merchant-logo-tile'))).height).toBe(36);
        await fits();
        await capture(`insights-spending-${view}`);
        if (width < 640) {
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
        const inside = async () => {
          expect.soft(await outside(categories, 'li, li span, svg, svg text')).toEqual([]);
          // A row's hover reaches past the column on purpose; what it holds stays inside.
          for (const list of lists) expect.soft(await outside(list, 'li span, li svg')).toEqual([]);
        };
        await inside();
        const picker = async () => {
          await page
            .getByRole('main')
            .getByRole('button', {name: view === 'year' ? '2026' : /^Nov(ember)? 2026$/})
            .click();
          const choices = page.getByRole('dialog', {name: 'Choose a month or year'});
          await expect(choices).toBeVisible();
          await expectNoHorizontalOverflow(page);
          expect.soft(await outside(choices, 'button')).toEqual([]);
          await page.keyboard.press('Escape');
          await expect(choices).toHaveCount(0);
        };
        await picker();
        await atLargeText(page, async () => {
          await expectNoHorizontalOverflow(page);
          await inside();
          await picker();
        });
      }

      // The view holding one month far above the others.
      const extreme = name === 'demo' ? 'year' : 'month';
      for (const [view, address] of [
        ['month', ''],
        ['year', '&period=2025'],
      ]) {
        await page.goto(`/insights?tab=cash${address}`);
        const flow = page.getByRole('region', {name: /^Where your money went/});
        const months = page.getByRole('region', {name: 'Left over each month'});
        await expect(flow.getByRole('list', {name: 'Went out'})).toBeVisible();
        await expect(page.getByTestId('balance-line')).toBeVisible();
        await expect(months.locator('[data-cut]')).toHaveCount(view === extreme ? 1 : 0);
        await fits();
        await capture(`insights-cash-flow-${view}`);
        const inside = async () => {
          const {width: section} = await boxOf(months);
          if (section >= 12 * 44)
            await months
              .getByRole('link', {name: view === 'year' ? /^June 2025/ : /^November 2026/})
              .hover();
          else await months.getByRole('slider').press('End');
          const read = await boxOf(months.getByTestId('left-over-reading'));
          expect.soft(read.x).toBeGreaterThanOrEqual(0);
          expect.soft(read.x + read.width).toBeLessThanOrEqual(width);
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

      await page.goto(`/insights?merchant=${MARKET_ID}`);
      const details =
        width >= 1024
          ? page.getByRole('complementary', {name: 'Merchant'})
          : page.getByRole('dialog', {name: 'Merchant'});
      await expect(details.getByTestId('merchant-total')).toBeVisible();
      await expectLoaded(details);
      await animationsSettled(details);
      await capture('insights-merchant');
      await expectTheme(page, theme);
      await expectOnCard(details);
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      expect.soft(await outside(details, 'button, a, h2, dd')).toEqual([]);

      for (const period of ['12m', 'all']) {
        await page.goto(
          `/insights/categories/HOUSING_AND_UTILITIES${period === 'all' ? '?period=all' : ''}`,
        );
        const spending = page.getByRole('region', {name: 'Spending'});
        const merchants = page.getByRole('region', {name: 'Top merchants'});
        const transactions = page.getByRole('region', {name: 'Transactions'});
        await expect(spending.getByRole('list', {name: /^Spent per/})).toBeVisible();
        await expect(merchants.getByRole('button', {name: /Example/}).first()).toBeVisible();
        await expect(transactions.getByRole('listitem').first()).toBeVisible();
        await expectLoaded(page);
        await capture(`insights-category-${period}`);
        await expectNoHorizontalOverflow(page);
        expect.soft(await brokenAmounts(page)).toEqual([]);
        if (width < 640) expect.soft(await smallTargets(page, 'main')).toEqual([]);
        expect.soft(await outside(spending, 'dd, li, span')).toEqual([]);
        await atLargeText(page, async () => {
          // The page overflows at 320px with large text: WISP-269.
          if (width > 320) await expectNoHorizontalOverflow(page);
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
        const main = await boxOf(spending);
        const side = await boxOf(page.getByRole('complementary', {name: 'Category details'}));
        if (width >= 1280) expect(side.x).toBeGreaterThan(main.x + main.width);
        else expect(side.y).toBeGreaterThan(main.y + main.height);
      }
      expect(errors).toEqual([]);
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
