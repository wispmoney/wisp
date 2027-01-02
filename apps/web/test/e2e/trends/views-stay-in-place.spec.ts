import type {Page} from '@playwright/test';
import type {ScopedBankBalanceTrend, ScopedSpendingPace} from '@wisp/contracts';

import {cashFlowBankData, paid} from '../../data/home-bank-data.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, holdRequests, worstCaseReply} from '../../utils/api-mocks';
import {
  atLargeText,
  atUsualText,
  boxOf,
  brokenAmounts,
  expectNoHorizontalOverflow,
  layoutShifts,
} from '../../utils/layout';
import {reconnect} from '../../utils/requests';
import {
  breakdownRows,
  compareWith,
  openReport,
  reportLines,
  reportPlaces,
  showTab,
  spent,
  viewed,
} from '../../utils/trends';

test.use({
  serviceWorkers: 'block',
  timezoneId: 'Europe/Amsterdam',
  viewport: {width: 1440, height: 1000},
});

const MARCH = 'period=2026-03-01';

for (const width of [390, 1440])
  for (const {what, address} of [
    {what: 'a running month', address: 'compare=previous'},
    {what: 'a year', address: 'interval=year&period=2025-01-01&compare=previous'},
    {what: 'a running year', address: 'interval=year&period=2026-01-01'},
    {what: 'own days over two years', address: 'interval=custom&period=2025-11-10&to=2026-02-08'},
  ])
    test(`at ${width}px switching the view of ${what} moves neither the line nor the headings`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 1000});
      await openReport(page, bankData, address);
      await expect(spent(page).amount).toBeVisible();
      const atSpending = await reportPlaces(page);
      for (const [tab, view, rows] of [
        ['Income', 'income', 'From whom'],
        ['Left over', 'left-over', 'In and out'],
        ['Balance', 'balance', 'By account'],
      ] as const) {
        await showTab(page, tab).click();
        await expect(page.getByRole('region', {name: rows})).toBeVisible();
        await expect(viewed(page, view).chart).toBeVisible();
        expect.soft(layoutShifts(atSpending, await reportPlaces(page)), tab).toEqual([]);
      }
    });

test('nothing moves while the next visit to a view loads', async ({page, bankData}) => {
  await openReport(page, bankData, `view=income&${MARCH}`);
  await expect(breakdownRows(page, 'From whom')).toHaveCount(1);
  await expect(spent(page).chart).toHaveCount(0);
  const loaded = await reportPlaces(page);
  const release = await holdRequests(
    page,
    /\/bank-transactions\/(spending-pace|period-spending|summary|breakdown)\?/,
  );
  try {
    await page.reload();
    await expect(page.getByText('Loading who paid you')).toBeAttached();
    expect(layoutShifts(loaded, await reportLines(page))).toEqual([]);
  } finally {
    release();
  }
  await expect(breakdownRows(page, 'From whom')).toHaveCount(1);
  expect(layoutShifts(loaded, await reportPlaces(page))).toEqual([]);
});

const TEXTS = [
  ['usual', atUsualText],
  ['large', atLargeText],
] as const;
const VIEWS = ['Spending', 'Income', 'Left over', 'Balance'] as const;

const withUncounted = (page: Page, count: number) =>
  worstCaseReply(page, '**/bank-transactions/spending-pace?**', async (route) => {
    const response = await route.fetch();
    const pace = (await response.json()) as ScopedSpendingPace;
    const excluded = {...pace.excluded, missingBaseAmount: count};
    await fulfillJson<ScopedSpendingPace>(route, {...pace, excluded}, response);
  });

for (const [width, text, atText] of [
  [320, 'large', atLargeText],
  [390, 'usual', atUsualText],
  [1440, 'usual', atUsualText],
] as const)
  test(`at ${width}px with ${text} text an account added last month moves nothing between the views and months, and its long name fits`, async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30_000);
    await page.setViewportSize({width, height: 1000});
    const alias = 'Voorbeeldhuishoudspaarrekeningzonderenkelespatieofkoppelteken';
    await bankData({
      accounts: [
        {
          alias,
          balance: '1000.00',
          transactionsFetchedThrough: '2026-11-05',
          transactions: [paid('2026-10-10', '-10.00', 'Example Florist', 'GROCERIES')],
        },
      ],
    });
    await openReport(page, bankData, 'view=balance');
    const note = viewed(page, 'balance').delta.getByText(`${alias} counts from 10 Oct`);
    await atText(page, async () => {
      await expect(viewed(page, 'balance').chart).toBeVisible();
      const placed = await reportPlaces(page);
      for (const month of ['November', 'October', 'September']) {
        for (const tab of VIEWS) {
          await showTab(page, tab).click();
          const report = page.getByRole('region', {name: new RegExp(` in ${month} 2026$`)});
          await expect(report.getByRole('slider')).toBeVisible();
          expect
            .soft(layoutShifts(placed, await reportPlaces(page)), `${month}, ${tab}`)
            .toEqual([]);
          await expectNoHorizontalOverflow(page);
        }
        await expect(note).toHaveCount(month === 'October' ? 1 : 0);
        await page.getByRole('button', {name: 'Previous month'}).click();
      }
    });
  });

for (const width of [320, 360, 390, 1000, 1440])
  for (const [text, atText] of TEXTS)
    test(`at ${width}px with ${text} text the chart, its axis and the heading stand still in every view, in a running month, an ended one and one whose total lacks a rate, also on a read day`, async ({
      page,
      bankData,
    }) => {
      test.setTimeout(30_000);
      await page.setViewportSize({width, height: 1000});
      await withUncounted(page, 3);
      let lacksRate = false;
      await worstCaseReply(page, '**/bank-transactions/balance-trend?**', async (route) => {
        const response = await route.fetch();
        const trend = (await response.json()) as ScopedBankBalanceTrend;
        const last = trend.periods.length - 1;
        const periods = trend.periods.map((period, i) => ({
          ...period,
          total: lacksRate && i === last ? null : period.total,
          accounts: period.accounts.map((account) =>
            lacksRate && i === last ? {...account, balance: null} : account,
          ),
        }));
        await fulfillJson<ScopedBankBalanceTrend>(route, {...trend, periods}, response);
      });
      await openReport(page, bankData, 'compare=previous');
      const report = page.getByRole('region', {name: / in (October|November) 2026$/});
      const chart = report.getByRole('slider');
      const reset = report.getByRole('button', {name: 'Reset'});
      await atText(page, async () => {
        await expect(chart).toBeVisible();
        const placed = await reportPlaces(page);
        const everyView = async (month: string) => {
          for (const tab of VIEWS) {
            await showTab(page, tab).click();
            await expect(chart).toBeVisible();
            expect
              .soft(layoutShifts(placed, await reportPlaces(page)), `${month}, ${tab}`)
              .toEqual([]);
            await chart.press('ArrowLeft');
            await expect(reset).toBeVisible();
            expect
              .soft(layoutShifts(placed, await reportPlaces(page)), `${month}, ${tab}, read`)
              .toEqual([]);
            await reset.click();
          }
        };
        await everyView('running');
        await page.getByRole('button', {name: 'Previous month'}).click();
        await expect(page.getByRole('region', {name: 'Balance in October 2026'})).toBeVisible();
        await everyView('ended');
        lacksRate = true;
        await reconnect(page);
        await expect(
          report.getByText(/^No total, because an exchange rate/).filter({visible: true}),
        ).toBeVisible();
        await everyView('no total');
      });
    });

for (const width of [320, 360, 390])
  for (const [text, atText] of TEXTS)
    test(`at ${width}px with ${text} text uncounted transactions end the breakdown, and what came in and went out keeps its distance and stands level with Reset`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 1000});
      await withUncounted(page, 3);
      await openReport(page, bankData, 'view=left-over');
      await atText(page, async () => {
        const region = page.getByRole('region', {name: / in November 2026$/});
        const note = page.getByRole('link', {name: "3 transactions aren't in EUR totals"});
        await expect(note).toBeVisible();
        const last = await boxOf(breakdownRows(page, 'In and out').last());
        expect((await boxOf(note)).y).toBeGreaterThanOrEqual(last.y + last.height);
        const pair = await boxOf(region.getByRole('link', {name: /^Out so far/}));
        const sentence = await boxOf(viewed(page, 'left-over').delta);
        expect(sentence.y - (pair.y + pair.height)).toBeGreaterThanOrEqual(10);
        await region.getByRole('slider').press('ArrowLeft');
        const reset = await boxOf(region.getByRole('button', {name: 'Reset'}));
        const read = await boxOf(viewed(page, 'left-over').amount);
        expect(reset.y + reset.height / 2).toBeGreaterThan(read.y);
        expect(reset.y + reset.height / 2).toBeLessThan(read.y + read.height);
      });
    });

for (const width of [320, 360, 390, 1000])
  for (const [text, atText] of TEXTS)
    test(`at ${width}px with ${text} text a running month in hundreds of millions of forints keeps the pair as small amounts have it, and the chart in place in every view`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 1000});
      const {accounts, ...data} = cashFlowBankData({
        balance: '98765432.00',
        spending: () => ({HOUSING_AND_UTILITIES: 812_480_000}),
        income: () => ({'Example Employer': 914_250_000}),
        through: '2026-10-30',
      });
      let small: Partial<ScopedSpendingPace> = {income: '1.00', spending: '1.00'};
      await worstCaseReply(page, '**/bank-transactions/spending-pace?**', async (route) => {
        const response = await route.fetch();
        const pace = (await response.json()) as ScopedSpendingPace;
        await fulfillJson<ScopedSpendingPace>(route, {...pace, ...small}, response);
      });
      await page.clock.setFixedTime(new Date('2026-10-30T12:00:00.000Z'));
      await bankData({...data, accounts: accounts.map((one) => ({...one, currency: 'HUF'}))});
      await page.goto('/trends?view=left-over');
      await atText(page, async () => {
        const region = page.getByRole('region', {name: / in October 2026$/});
        const cameIn = region.getByRole('link', {name: /^In so far/});
        const wentOut = region.getByRole('link', {name: /^Out so far/});
        await expect(wentOut).toHaveText(/^Out so farHUF\s1(\.00)?$/);
        const apart = async () => (await boxOf(wentOut)).y - (await boxOf(cameIn)).y;
        const usual = await apart();
        small = {};
        await reconnect(page);
        await expect(wentOut).toContainText('812,480,000');
        expect(await apart()).toBe(usual);
        expect(await brokenAmounts(page)).toEqual([]);
        const placed = await reportPlaces(page);
        for (const tab of ['Spending', 'Income', 'Balance', 'Left over'] as const) {
          await showTab(page, tab).click();
          await expect(region.getByRole('slider')).toBeVisible();
          expect.soft(layoutShifts(placed, await reportPlaces(page)), tab).toEqual([]);
        }
      });
    });

for (const {view, earlier} of [
  {view: 'income', earlier: /\/spending-pace\?.*2026-02/},
  {view: 'balance', earlier: /\/balance-trend\?.*2026-02/},
] as const)
  test(`the comparison menu of ${view} appears together with its sentence on the first load`, async ({
    page,
    bankData,
  }) => {
    const release = await holdRequests(page, earlier);
    try {
      await openReport(page, bankData, `view=${view}&${MARCH}&compare=previous`);
      await expect(viewed(page, view).amount).toBeVisible();
      await expect.poll(() => release.held.length).toBe(1);
      await expect(compareWith(page)).toHaveCount(0);
    } finally {
      release();
    }
    await expect(compareWith(page)).toBeVisible();
    await expect(viewed(page, view).delta).toContainText('€');
  });
