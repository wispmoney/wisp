import type {Locator, Page} from '@playwright/test';
import type {Account, StandsOut, TestBankDataRequest, TestBankDataResponse} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {HOME_NOW, homeBankData, standingOutHome} from '../../data/home-bank-data.data';
import {
  HOME_CONNECTION,
  HOME_REVIEW_COUNTS,
  homeStandsOut,
  mockSyntheticHome,
} from '../../data/home-history.data';
import {mockWorstHome, worstCase, worstConnections} from '../../data/home-worst-case.data';
import {expect, home, test} from '../../fixtures';
import {mockApi} from '../../utils/api-mocks';
import {
  atLargeText,
  boxOf,
  brokenAmounts,
  capturePolish,
  contentCard,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectPanelBesideCard,
  expectPhoneTargets,
  expectTheme,
  outside,
  smallTargets,
  storeTheme,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {openSeries} from '../../utils/recurring';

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

const homeSections = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('region')
    .evaluateAll((all) => all.map((section) => section.getAttribute('aria-label')));

const paceReading = (page: Page) => home(page).monthBand.getByText(/^\d{1,2} Nov.+usual/);

async function openHome(page: Page, width: number, theme: 'light' | 'dark') {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.setViewportSize({width, height: 1000});
  await storeTheme(page, theme);
  return errors;
}

async function expectHomeFits(page: Page, name: string, width: number, theme: string) {
  await expectTheme(page, theme as 'light' | 'dark');
  await expect(home(page).pace).toBeVisible();
  await expect
    .poll(() => homeSections(page))
    .toEqual([
      'This month',
      'Needs you',
      'Stands out this month',
      'Coming up',
      'Latest transactions',
    ]);
  await expectLoaded(page);
  await page.evaluate(() => document.fonts.ready);
  await capturePolish(page, `home-${name}-${theme}-${width}.png`, width >= 640);
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenOnHome(page)).toEqual({amounts: [], outside: []});
  const latest = home(page).section('Latest transactions').getByRole('link').nth(1);
  expect.soft((await boxOf(latest)).height).toBe(60);
  expect.soft((await boxOf(latest.getByTestId('merchant-logo-tile'))).height).toBe(36);
  expect.soft((await boxOf(oneOffOf(page).getByTestId('merchant-logo-tile'))).height).toBe(36);
  expect.soft((await boxOf(page.getByRole('heading', {level: 1}))).height).toBeLessThan(30);
}

async function expectOneOffRow(page: Page, width: number) {
  if (width === 1440 || width === 390) expect.soft((await boxOf(oneOffOf(page))).height).toBe(60);
}

async function expectFitsAtLargeText(page: Page, width: number, theme: string) {
  if (![1440, 1024, 768, 390, 320].includes(width)) return;
  await atLargeText(page, async () => {
    await capturePolish(page, `home-large-text-worst-case-${theme}-${width}.png`, width >= 640);
    await expectNoHorizontalOverflow(page);
    expect.soft(await brokenOnHome(page), '150% text').toEqual({amounts: [], outside: []});
  });
}

const brokenOnHome = async (page: Page) => ({
  amounts: await brokenAmounts(page),
  outside: await outside(page.getByRole('main'), 'a, button, li, h2, svg'),
});

const oneOffOf = (page: Page) =>
  home(page)
    .section('Stands out this month')
    .getByRole('link', {name: /^One-off purchase/});

for (const {width, theme} of layouts) {
  test(`Home fits demo data at ${width}px in ${theme}`, async ({page, bankData}) => {
    const errors = await openHome(page, width, theme);
    await bankData(standingOutHome());
    await page.clock.setFixedTime(HOME_NOW);
    await page.goto('/');
    await expectHomeFits(page, 'demo', width, theme);
    await expectOneOffRow(page, width);
    await expectPhoneTargets(page, width);
    expect(errors).toEqual([]);
  });
}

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
      await mockApi<StandsOut>(page, '**/bank-transactions/stands-out?**', homeStandsOut());
      await mockWorstHome(page);
      await page.goto('/');
      await expectHomeFits(page, 'worst-case', width, theme);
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
      await expect(home(page).section('Coming up').getByRole('listitem')).toHaveCount(6);
      await expect(home(page).section('Stands out this month').getByRole('listitem')).toHaveCount(
        4,
      );
      await expect(home(page).monthBand.getByTestId('pace-run')).toHaveCount(2);
      await home(page).paceLine.focus();
      for (const key of ['Home', 'End']) {
        await home(page).paceLine.press(key);
        await expect(paceReading(page)).toBeVisible();
        await expectNoHorizontalOverflow(page);
        const reading = await boxOf(paceReading(page));
        expect.soft(reading.x).toBeGreaterThanOrEqual(0);
        expect.soft(reading.y).toBeGreaterThanOrEqual(0);
        expect.soft(reading.x + reading.width).toBeLessThanOrEqual(width);
      }
      await expectPhoneTargets(page, width);
      expect(errors).toEqual([]);
    });
  }

  async function scrollWorstHome(page: Page, height: number) {
    await page.setViewportSize({width: 1280, height});
    await mockSyntheticHome(page, {history: worstCase(), connections: worstConnections()});
    await mockWorstHome(page);
    await page.goto('/');
    await expect(home(page).paceLine).toBeVisible();
    await expectLoaded(page);
    const needs = home(page).section('Needs you');
    const before = await boxOf(needs);
    await home(page).section('Latest transactions').getByRole('link').last().focus();
    await expect.poll(async () => (await boxOf(needs)).y).toBeLessThan(before.y - 200);
    await expect(page.getByRole('heading', {level: 1})).toBeInViewport({ratio: 1});
    return {
      titleRow: page.locator('main [data-pinned-header]'),
      line: await themeColour(page, 'border'),
      none: 'rgba(0, 0, 0, 0)',
    };
  }

  test('in a desktop window 800px tall the title and the month stay on screen while Home scrolls', async ({
    page,
  }) => {
    const {titleRow, line, none} = await scrollWorstHome(page, 800);
    await expect(titleRow).toHaveCSS('border-bottom-color', none);
    await expect(home(page).monthBand).toHaveCSS('border-bottom-color', line);
    await expect(home(page).paceLine).toBeInViewport({ratio: 1});
    const action = home(page).section('Needs you').getByRole('button', {name: 'Reconnect'}).first();
    await action.focus();
    const band = await boxOf(home(page).monthBand);
    await expect
      .poll(async () => (await boxOf(action)).y)
      .toBeGreaterThanOrEqual(band.y + band.height);
  });

  test('in a desktop window 600px tall the title alone stays on screen while Home scrolls', async ({
    page,
  }) => {
    const {titleRow, line, none} = await scrollWorstHome(page, 600);
    await expect(titleRow).toHaveCSS('border-bottom-color', line);
    await expect(home(page).monthBand).toHaveCSS('border-bottom-color', none);
    await expect(home(page).paceLine).not.toBeInViewport();
  });
});

async function merchantIdOf(page: Page, name: string) {
  await page.goto('/insights?period=2026-10&by=merchant');
  const link = page
    .getByRole('region', {name: 'By merchant'})
    .getByRole('link', {name: new RegExp(`^${name} `)});
  return new URL((await link.getAttribute('href'))!, page.url()).searchParams.get('merchant')!;
}

async function seriesPathOf(page: Page, name: string) {
  await page.goto('/recurring');
  await openSeries(page, name);
  const {pathname, search} = new URL(page.url());
  return `${pathname}${search}`;
}

test('text actions and Load more buttons share one style on a category, a merchant and Recurring, as do their transaction lists’ headings', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await bankData(homeBankData());
  await page.clock.setFixedTime(HOME_NOW);
  const market = await merchantIdOf(page, 'Example Market');
  const housing = await seriesPathOf(page, 'Example Housing');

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
  await page.goto('/insights/categories/SHOPPING?period=all');
  const transactions = page.getByRole('region', {name: 'Transactions'});
  styles.push(await style(transactions.getByRole('link', {name: 'Open in Transactions'})));
  const headings = [await heading(transactions.getByRole('heading', {name: 'Transactions'}))];
  const loadMores = [await style(transactions.getByRole('button', {name: 'Load more'}))];

  await page.goto(`/insights?merchant=${market}`);
  const merchant = page.getByRole('complementary', {name: 'Merchant'});
  styles.push(await style(merchant.getByRole('link', {name: 'Open in Transactions'})));
  loadMores.push(await style(merchant.getByRole('button', {name: 'Load more'})));
  headings.push(await heading(merchant.getByRole('heading', {name: '69 transactions'})));
  await page.goto(housing);
  const recurring = page.getByRole('region', {name: 'Recurring payment details'});
  styles.push(
    await style(
      recurring.getByRole('region', {name: 'Payments'}).getByRole('link', {name: 'All 24'}),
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
  demo: {name: 'demo', badge: '3', tabsWithBadge: [/^Transactions, /], bankProblem: false},
  'worst-case': {
    name: 'worst-case',
    badge: '99+',
    tabsWithBadge: [/^Transactions, /, /^Accounts, /],
    bankProblem: true,
  },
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

async function openShell(page: Page, data: ShellData, width: number, theme: 'light' | 'dark') {
  await page.setViewportSize({width, height: 900});
  await storeTheme(page, theme);
  await page.goto('/insights');
  await expectTheme(page, theme);
  await expect(page.getByRole('heading', {name: 'Insights', level: 1})).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  await capturePolish(page, `shell-${data.name}-${theme}-${width}.png`);
  await expect(page.getByText(data.badge, {exact: true}).locator('visible=true')).toBeVisible();
  await expectNoHorizontalOverflow(page);
  return boxOf(page.getByRole('heading', {level: 1}));
}

async function expectDesktopShell(
  page: Page,
  data: ShellData,
  email: string,
  theme: 'light' | 'dark',
) {
  const title = await openShell(page, data, 1440, theme);
  const sidebar = page.locator('[data-sidebar="sidebar"]');
  const edge = await boxOf(sidebar.locator('xpath=..'));
  expect({x: edge.x, height: edge.height}).toEqual({x: 0, height: 900});
  const card = await boxOf(contentCard(page));
  expect(card.x).toBe(edge.x + edge.width);
  expect(title.x).toBe(card.x + 1 + 24);
  expect.soft(await outside(sidebar, 'a, button, span')).toEqual([]);
  await expect(sidebar.getByText(email)).toHaveCount(0);
  const settings = await boxOf(sidebar.getByRole('link', {name: 'Settings'}));
  expect(settings).toMatchObject({x: edge.x + 10, height: 32});
  expect(settings.y + settings.height).toBe(900 - 12);
  const transactions = sidebar.getByRole('link', {name: /^Transactions, /});
  const badge = await boxOf(transactions.getByText(data.badge, {exact: true}));
  const row = await boxOf(transactions);
  expect.soft(badge.x + badge.width).toBeLessThanOrEqual(row.x + row.width);
  await expect(sidebar.getByRole('link', {name: /^Accounts, /}).locator('i')).toHaveCount(
    Number(data.bankProblem),
  );
}

async function expectPhoneShell(
  page: Page,
  data: ShellData,
  width: number,
  theme: 'light' | 'dark',
) {
  const title = await openShell(page, data, width, theme);
  const header = page.getByRole('heading', {level: 1}).locator('xpath=ancestor::header');
  const tabs = page.getByRole('navigation', {name: 'Primary'});
  const [headerBox, bar] = [await boxOf(header), await boxOf(tabs)];
  expect({x: headerBox.x, width: headerBox.width}).toEqual({x: 0, width});
  expect({x: bar.x, width: bar.width}).toEqual({x: 0, width});
  expect(title.x).toBe(16);
  expect.soft(await smallTargets(header)).toEqual([]);
  expect.soft(await smallTargets(tabs)).toEqual([]);
  for (const label of data.tabsWithBadge) {
    const tab = tabs.getByRole('link', {name: label});
    expect.soft(await outside(tab, 'span, i'), String(label)).toEqual([]);
  }
  expect.soft((await boxOf(tabs.getByText(data.badge, {exact: true}))).height).toBe(18);
}

for (const theme of ['light', 'dark'] as const) {
  test(`the shell fits demo data at 1440px in ${theme}`, async ({page, freshAccount, bankData}) => {
    await bankData(homeBankData());
    await page.clock.setFixedTime(HOME_NOW);
    await expectDesktopShell(page, shellData.demo, freshAccount.email, theme);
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
      await expectDesktopShell(page, shellData['worst-case'], WORST_ACCOUNT.email, theme);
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
    {path: `/transactions?transactionId=${transactionIds[0]}`, rail: 'Transaction details'},
    {path: await seriesPathOf(page, 'Example Housing'), rail: 'Recurring payment'},
  ];
}

for (const width of [1440, 1024]) {
  test(`an open details panel sits beside the content card, which keeps its scrollbar in reach, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    for (const {path, rail} of await openPanels(page, width, bankData)) {
      await page.goto(path);
      await expectPanelBesideCard(page, page.getByRole('complementary', {name: rail}), path);
      await expectNoHorizontalOverflow(page);
    }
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
