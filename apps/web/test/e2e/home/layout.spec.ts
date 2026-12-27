import type {Locator, Page} from '@playwright/test';
import type {
  Account,
  ReportingCurrency,
  ScopedStandsOut,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {
  FULL_MONTH_NOW,
  HOME_NOW,
  fullMonthHome,
  homeBankData,
  standingOutHome,
} from '../../data/home-bank-data.data';
import {
  HOME_CONNECTION,
  HOME_REVIEW_COUNTS,
  homeStandsOut,
  mockSyntheticHome,
} from '../../data/home-history.data';
import {
  UNBROKEN_BANK,
  mockWorstHome,
  worstCase,
  worstConnections,
} from '../../data/home-worst-case.data';
import {expect, home, sidebar, test} from '../../fixtures';
import {SETTLED_REPORTING_CURRENCY, mockApi} from '../../utils/api-mocks';
import {
  atLargeText,
  boxOf,
  brokenAmounts,
  capturePolish,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectPanelBesidePage,
  expectPhoneTargets,
  expectTheme,
  gapBetween,
  outside,
  smallTargets,
  storeTheme,
} from '../../utils/layout';
import {merchantIdOf} from '../../utils/trends';
import {openSeries} from '../../utils/upcoming';

test.use({timezoneId: 'Europe/Amsterdam'});

const worstCaseData = () => test.use({storageState: {cookies: [], origins: []}});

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

const SECTION_SPACE = 32;
const PHONE_HEADER_LINE = 1;
const WIDE = 1000;

const WIDE_SECTIONS = [
  'Spending',
  'Needs you',
  'Latest transactions',
  'Total balance',
  'By category',
  'Stands out this month',
  'Coming up',
];
const PHONE_SECTIONS = [
  'Spending',
  'By category',
  'Needs you',
  'Stands out this month',
  'Coming up',
  'Latest transactions',
];

const homeSections = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('region')
    .evaluateAll((all) => all.map((section) => section.getAttribute('aria-label')));

async function openHome(page: Page, width: number, theme: 'light' | 'dark') {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({width, height: 1000});
  await storeTheme(page, theme);
  return errors;
}

const markSize = (width: number) => (width >= WIDE ? 32 : 39);

async function expectHomeFits(page: Page, name: string, width: number, theme: string) {
  await expectTheme(page, theme as 'light' | 'dark');
  await expect(home(page).figure).toBeVisible();
  await expect
    .poll(() => homeSections(page))
    .toEqual(width >= WIDE ? WIDE_SECTIONS : PHONE_SECTIONS);
  await expectLoaded(page);
  await page.evaluate(() => document.fonts.ready);
  await capturePolish(page, `home-${name}-${theme}-${width}.png`, width >= 640);
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenOnHome(page)).toEqual({amounts: [], outside: []});
  const latest = home(page).section('Latest transactions').getByRole('link').nth(1);
  expect.soft((await boxOf(latest)).height).toBe(width >= WIDE ? 51 : 64);
  expect.soft((await boxOf(markIn(latest))).height).toBe(markSize(width));
  expect.soft((await boxOf(markIn(standsOutOf(page)))).height).toBe(markSize(width));
  const spending = home(page).spending.getByRole('heading', {name: 'Spending'});
  expect.soft((await boxOf(spending)).height).toBeLessThan(30);
}

async function expectAwaitedRow(page: Page) {
  const row = home(page)
    .section('Coming up')
    .getByRole('link', {name: /No data yet from/});
  await expect(row).toHaveAccessibleName(new RegExp(UNBROKEN_BANK));
  const line = await row
    .getByText(/^No data yet/)
    .last()
    .evaluate((text) => {
      const {lineHeight} = getComputedStyle(text);
      return text.getBoundingClientRect().height / parseFloat(lineHeight);
    });
  expect.soft(line, 'lines the late bank takes').toBeCloseTo(1, 1);
}

async function expectStandsOutRow(page: Page, width: number) {
  if (width === 1440 || width === 390)
    expect.soft((await boxOf(standsOutOf(page))).height).toBe(width >= WIDE ? 51 : 64);
}

async function expectPriceRiseWhole(page: Page) {
  const change = home(page)
    .section('Stands out this month')
    .getByText(/^went up/);
  const lines = await change.evaluate((element) => {
    const lineHeight = parseFloat(getComputedStyle(element).lineHeight);
    return element.parentElement!.getBoundingClientRect().height / lineHeight;
  });
  expect.soft(lines, 'lines a price rise takes').toBeLessThanOrEqual(3.1);
}

async function expectStatsShareLine(page: Page) {
  const stats = await home(page)
    .spending.getByRole('link', {name: /^(Income|Left over)/})
    .evaluateAll((links) =>
      links.map((link) => ({
        cell: link.getBoundingClientRect().top,
        amount: link.querySelector('.figure')!.getBoundingClientRect().bottom,
        icon: link.querySelector('svg')!.getBoundingClientRect().width,
      })),
    );
  expect.soft(stats).toHaveLength(2);
  const [income, left] = stats;
  if (income.cell === left.cell) expect.soft(left.amount).toBeCloseTo(income.amount, 0);
  expect.soft(left.icon).toBe(income.icon);
}

async function expectFitsAtLargeText(page: Page, width: number, theme: string) {
  if (![1440, 1024, 768, 390, 320].includes(width)) return;
  await atLargeText(page, async () => {
    await capturePolish(page, `home-large-text-worst-case-${theme}-${width}.png`, width >= 640);
    await expectNoHorizontalOverflow(page);
    expect.soft(await brokenOnHome(page), '150% text').toEqual({amounts: [], outside: []});
    await expectAwaitedRow(page);
    await expectStatsShareLine(page);
    await expectPriceRiseWhole(page);
  });
}

const brokenOnHome = async (page: Page) => ({
  amounts: await brokenAmounts(page),
  outside: await outside(page.getByRole('main'), 'a, button, li, h2, svg'),
});

const markIn = (row: Locator) =>
  row
    .locator('span[aria-hidden]')
    .filter({has: row.page().locator('svg, img')})
    .first();

const standsOutOf = (page: Page) =>
  home(page).section('Stands out this month').getByRole('link').first();

for (const {width, theme} of layouts) {
  test(`Home fits demo data at ${width}px in ${theme}`, async ({page, bankData}) => {
    const errors = await openHome(page, width, theme);
    await bankData(standingOutHome());
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');
    await expectHomeFits(page, 'demo', width, theme);
    await expectStandsOutRow(page, width);
    await expectPhoneTargets(page, width);
    expect(errors).toEqual([]);
  });
}

for (const [width, height] of [
  [1440, 900],
  [1480, 687],
])
  test(`in a window of ${width} x ${height}px, a full month with five accounts and nothing that needs the owner ends with the latest transactions, below the side column`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height});
    await bankData(fullMonthHome());
    await page.clock.setFixedTime(FULL_MONTH_NOW);
    await page.goto('/');
    const {balance, latest, section} = home(page);
    const coming = section('Coming up');
    await expect(latest.getByRole('listitem').first()).toContainText('Example Employer');
    await expectLoaded(page);
    await expect(section('Needs you')).toHaveCount(0);
    for (const [part, rows] of [
      [balance, 5],
      [section('By category'), 6],
      [section('Stands out this month'), 3],
      [coming, 3],
    ] as const)
      await expect(part.getByRole('listitem')).toHaveCount(rows);
    const [main, side] = [await boxOf(latest), await boxOf(coming)];
    expect(main.y + main.height).toBeGreaterThan(side.y + side.height);
  });

test.describe('with worst-case data', () => {
  worstCaseData();

  for (const {width, theme} of layouts) {
    test(`Home fits worst-case data at ${width}px in ${theme}`, async ({page}) => {
      const errors = await openHome(page, width, theme);
      await mockSyntheticHome(page, {
        history: worstCase(),
        connections: worstConnections(),
        reviewCounts: {
          ...HOME_REVIEW_COUNTS,
          uncategorized: 1284,
          waiting: 52840,
          waitingUntil: '2027-10-28',
          waitingLast: '2027-11-30',
        },
      });
      await mockApi<ScopedStandsOut>(page, '**/bank-transactions/stands-out?**', homeStandsOut());
      await mockWorstHome(page);
      await page.goto('/');
      await expectHomeFits(page, 'worst-case', width, theme);
      await expectAwaitedRow(page);
      await expectFitsAtLargeText(page, width, theme);
      await expect(home(page).section('Needs you').getByRole('listitem')).toContainText([
        'Reconnect Example Cooperative Savings and Loan Association of the Netherlands',
        'Reconnect Example Cooperative Savings and Loan Association of Luxembourg',
        'Import your Example Joint Household Account With A Very Long Name Number 1 statement',
        'Import your Example Joint Household Account With A Very Long Name Number 2 statement',
        '1,284 uncategorized transactions',
        '52,840 transactions will be categorized from 28 Oct 2027',
        'Set an import reminder',
      ]);
      await expect(home(page).section('Coming up').getByRole('listitem')).toHaveCount(3);
      await expect(home(page).section('Stands out this month').getByRole('listitem')).toHaveCount(
        3,
      );
      await expect(home(page).spendingLines).toHaveCount(2);
      await home(page).chart.focus();
      for (const key of ['Home', 'End']) {
        await home(page).chart.press(key);
        await expectNoHorizontalOverflow(page);
        const reading = await boxOf(home(page).dayPin);
        expect.soft(reading.x).toBeGreaterThanOrEqual(0);
        expect.soft(reading.y).toBeGreaterThanOrEqual(0);
        expect.soft(reading.x + reading.width).toBeLessThanOrEqual(width);
      }
      await expectPhoneTargets(page, width);
      expect(errors).toEqual([]);
    });
  }

  for (const {width, theme} of layouts)
    test(`Home’s notes about late, out-of-date and new accounts fit worst-case names at ${width}px in ${theme}`, async ({
      page,
    }) => {
      await openHome(page, width, theme);
      await mockSyntheticHome(page, {history: worstCase(), connections: worstConnections()});
      await mockWorstHome(page);
      await page.goto('/');
      const {delta, heldBack, outOfDate, scopeBand} = home(page);
      await expect(heldBack).toBeVisible();
      await expect(outOfDate).toBeVisible();
      await expect(delta).toContainText('counts from');
      await expectLoaded(page);
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenOnHome(page), 'account notes').toEqual({amounts: [], outside: []});
      await heldBack.getByRole('button').click();
      await expect(scopeBand).toBeVisible();
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenOnHome(page), 'scope band').toEqual({amounts: [], outside: []});
      await expectPhoneTargets(page, width);
    });

  for (const width of [390, 1000, 1440])
    test(`at ${width}px, the question which currency totals use keeps a section's space above Spending`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      await mockSyntheticHome(page);
      await mockWorstHome(page);
      await mockApi<ReportingCurrency>(page, '**/reporting-currency', {
        ...SETTLED_REPORTING_CURRENCY,
        confirmed: false,
        setupRequired: true,
        connectedCurrencies: ['EUR', 'GBP'],
      });
      await page.goto('/');
      const {figure, spending, section} = home(page);
      await expect(figure).toBeVisible();
      expect(await gapBetween(section('Which currency should totals use?'), spending)).toBeCloseTo(
        32,
      );
    });

  for (const [state, settings] of Object.entries({
    'before a currency is chosen': {currency: null, setupRequired: true},
    'with a chosen currency in question': {setupRequired: true},
    'while totals are recalculated': {recalculating: true},
  }))
    test(`on a phone ${state}, the first heading on Home stands a section's space under the balance`, async ({
      page,
    }) => {
      await page.setViewportSize({width: 390, height: 844});
      await mockSyntheticHome(page);
      await mockWorstHome(page);
      await mockApi<ReportingCurrency>(page, '**/reporting-currency', {
        ...SETTLED_REPORTING_CURRENCY,
        ...settings,
      });
      await page.goto('/');
      const heading = page.getByRole('main').getByRole('heading', {level: 2}).first();
      await expect(heading).toHaveText(
        /^(Which currency should totals use\?|Recalculating totals)/,
      );
      expect(await gapBetween(home(page).phoneBalance, heading)).toBeCloseTo(
        SECTION_SPACE + PHONE_HEADER_LINE,
        0,
      );
    });

  for (const height of [800, 600])
    test(`in a desktop window ${height}px tall the top bar stays on screen while Home scrolls`, async ({
      page,
    }) => {
      await page.setViewportSize({width: 1280, height});
      await mockSyntheticHome(page, {history: worstCase(), connections: worstConnections()});
      await mockWorstHome(page);
      await page.goto('/');
      const {chart, section} = home(page);
      await expect(chart).toBeVisible();
      await expectLoaded(page);
      const needs = section('Needs you');
      const before = await boxOf(needs);
      await section('Latest transactions').getByRole('link').last().focus();
      await expect.poll(async () => (await boxOf(needs)).y).toBeLessThan(before.y - 200);
      await expect(chart).not.toBeInViewport();
      await expect(sidebar(page).topBar).toBeInViewport({ratio: 1});
      const action = needs.getByRole('button', {name: 'Reconnect'}).first();
      await action.focus();
      const bar = await boxOf(sidebar(page).topBar);
      await expect
        .poll(async () => (await boxOf(action)).y)
        .toBeGreaterThanOrEqual(bar.y + bar.height);
    });
});

async function seriesPathOf(page: Page, name: string) {
  await page.goto('/upcoming');
  await openSeries(page, name);
  const {pathname, search} = new URL(page.url());
  return `${pathname}${search}`;
}

test('text actions and Load more buttons share one style on a category and a merchant, as do their transaction lists’ headings', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await bankData(homeBankData());
  await page.clock.setFixedTime(HOME_NOW);
  const market = await merchantIdOf(page, 'Example Market');

  const style = (action: Locator) =>
    action.evaluate((element: HTMLElement) => {
      const css = getComputedStyle(element);
      return {
        font: `${css.fontSize} ${css.fontWeight}`,
        color: css.color,
        padding: css.padding,
        // Browsers: offsetHeight is the layout height, unaffected by a dialog's opening zoom.
        height: element.offsetHeight,
      };
    });
  const heading = (title: Locator) =>
    title.evaluate((element: HTMLElement) => {
      const css = getComputedStyle(element);
      return `${css.fontSize}/${css.lineHeight} ${css.fontWeight} ${css.color}`;
    });
  const styles = [];
  await page.goto('/trends/categories/SHOPPING?period=all');
  const transactions = page.getByRole('region', {name: 'Transactions'});
  styles.push(await style(transactions.getByRole('link', {name: 'Open in Transactions'})));
  const headings = [await heading(transactions.getByRole('heading', {name: 'Transactions'}))];
  const loadMores = [await style(transactions.getByRole('button', {name: 'Load more'}))];

  await page.goto(`/trends?merchant=${market}`);
  const merchant = page.getByRole('complementary', {name: 'Merchant'});
  styles.push(await style(merchant.getByRole('link', {name: 'Open in Transactions'})));
  loadMores.push(await style(merchant.getByRole('button', {name: 'Load more'})));
  headings.push(await heading(merchant.getByRole('heading', {name: '69 transactions'})));

  expect(styles[0]).toMatchObject({font: '13px 400', height: 28});
  for (const item of styles) expect(item).toEqual(styles[0]);
  for (const item of loadMores) expect(item).toEqual(loadMores[0]);
  for (const item of headings) expect(item).toEqual(headings[0]);
});

const shellData = {
  demo: {name: 'demo', badge: '3', bankProblem: false},
  'worst-case': {name: 'worst-case', badge: '99+', bankProblem: true},
};
type ShellData = (typeof shellData)[keyof typeof shellData];

const WORST_ACCOUNT = createAccount({
  name: 'Aleksandra Wiśniewska-Kowalczyk von Hohenberg-Ostrowska',
  email: 'bartholomew.fitzgerald@northwind-industries-holdings.example.com',
});

async function mockWorstShell(page: Page) {
  await mockSyntheticHome(page, {
    connections: [
      {...HOME_CONNECTION, status: 'EXPIRED', syncStatus: 'EXPIRED'},
      {
        ...HOME_CONNECTION,
        id: '00000000-0000-4000-8000-0000000000e2',
        status: 'EXPIRED',
        syncStatus: 'EXPIRED',
      },
    ],
    reviewCounts: {...HOME_REVIEW_COUNTS, uncategorized: 1284},
  });
  await mockApi<Account>(page, '**/accounts/me', WORST_ACCOUNT);
}

const shownBadge = (tab: Locator, {badge}: ShellData) =>
  tab.getByText(badge, {exact: true}).filter({visible: true});

async function openShell(page: Page, data: ShellData, width: number, theme: 'light' | 'dark') {
  await page.setViewportSize({width, height: 900});
  await storeTheme(page, theme);
  await page.goto('/accounts');
  await expectTheme(page, theme);
  await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await capturePolish(page, `shell-${data.name}-${theme}-${width}.png`);
  await expect(page.getByText(data.badge, {exact: true}).locator('visible=true')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  return boxOf(page.getByRole('heading', {level: 1}));
}

async function expectDesktopShell(page: Page, data: ShellData, theme: 'light' | 'dark') {
  const title = await openShell(page, data, 1440, theme);
  const {item, settings, topBar, wordmark} = sidebar(page);
  expect(await boxOf(topBar)).toEqual({x: 0, y: 0, width: 1440, height: 75});
  expect((await boxOf(wordmark)).x).toBe(72);
  expect(title.y).toBeGreaterThanOrEqual(62);
  expect.soft(await outside(topBar, 'a, button, span')).toEqual([]);
  const profile = await boxOf(topBar.locator(settings));
  expect(profile).toMatchObject({width: 34, height: 34});
  expect(profile.x + profile.width).toBe(1440 - 72);
  await expect(shownBadge(item('Transactions, '), data)).toBeVisible();
  await expect(item('Accounts').locator('i')).toHaveCount(Number(data.bankProblem));
}

async function expectPhoneShell(
  page: Page,
  data: ShellData,
  width: number,
  theme: 'light' | 'dark',
) {
  const title = await openShell(page, data, width, theme);
  const header = page.getByTestId('app-phone-header');
  const {item, navigation} = sidebar(page);
  const [headerBox, dock] = [await boxOf(header), await boxOf(navigation)];
  const side = width < 366 ? 11 : 16;
  expect({x: headerBox.x, width: headerBox.width}).toEqual({x: 0, width});
  expect({x: dock.x, width: dock.width, height: dock.height}).toEqual({
    x: side,
    width: width - 2 * side,
    height: 58,
  });
  expect(title.x).toBe(16);
  expect.soft(await smallTargets(header)).toEqual([]);
  expect.soft(await smallTargets(navigation)).toEqual([]);
  const transactions = item('Transactions, ');
  expect.soft(await outside(transactions, 'span')).toEqual([]);
  expect.soft((await boxOf(shownBadge(transactions, data))).height).toBe(18);
  await expect(item('Accounts')).toHaveCount(0);
}

for (const theme of ['light', 'dark'] as const) {
  test(`the shell fits demo data at 1440px in ${theme}`, async ({page, bankData}) => {
    await bankData(homeBankData());
    await page.clock.setFixedTime(HOME_NOW);
    await expectDesktopShell(page, shellData.demo, theme);
  });

  for (const width of [390, 320]) {
    test(`the shell fits demo data at ${width}px in ${theme}`, async ({page, bankData}) => {
      await bankData(homeBankData());
      await page.clock.setFixedTime(HOME_NOW);
      await expectPhoneShell(page, shellData.demo, width, theme);
    });
  }
}

test.describe('with a worst-case account', () => {
  worstCaseData();

  for (const theme of ['light', 'dark'] as const) {
    test(`the shell fits worst-case data at 1440px in ${theme}`, async ({page}) => {
      await mockWorstShell(page);
      await expectDesktopShell(page, shellData['worst-case'], theme);
    });

    for (const width of [390, 320]) {
      test(`the shell fits worst-case data at ${width}px in ${theme}`, async ({page}) => {
        await mockWorstShell(page);
        await expectPhoneShell(page, shellData['worst-case'], width, theme);
      });
    }
  }
});

async function openPanels(
  page: Page,
  width: number,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  await page.setViewportSize({width, height: 900});
  const {
    bankAccounts: [{transactionIds}],
  } = await bankData(homeBankData());
  await page.clock.setFixedTime(HOME_NOW);
  return [
    {
      id: transactionIds[0],
      path: `/transactions?transactionId=${transactionIds[0]}`,
      rail: 'Transaction details',
    },
    {
      id: null,
      path: await seriesPathOf(page, 'Example Housing'),
      rail: 'Recurring payment',
    },
  ];
}

for (const width of [1440, 1024]) {
  test(`an open details panel sits beside the page column, which keeps its scrollbar in reach, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    const [details, payment] = await openPanels(page, width, bankData);
    const railOf = ({rail}: typeof details) => page.getByRole('complementary', {name: rail});
    await page.goto(details.path);
    await expect(railOf(details)).toBeInViewport();
    await expectNoHorizontalOverflow(page);
    await page.goto(payment.path);
    await expect(railOf(payment)).toBeInViewport();
    await expectNoHorizontalOverflow(page);
    await page.goto(`${payment.path}&payment=${details.id}`);
    await expectPanelBesidePage(page, railOf(payment), 'a payment opened from it');
    await expectNoHorizontalOverflow(page);
  });
}

for (const width of [390, 320]) {
  test(`an open details panel opens as a sheet at ${width}px`, async ({page, bankData}) => {
    for (const {path} of await openPanels(page, width, bankData)) {
      await page.goto(path);
      await expect(page.getByRole('dialog')).toBeVisible();
      await expectNoHorizontalOverflow(page);
    }
  });
}
