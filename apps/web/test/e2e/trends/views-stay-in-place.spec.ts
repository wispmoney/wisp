import type {ScopedSpendingPace} from '@wisp/contracts';

import {cashFlowBankData} from '../../data/home-bank-data.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, holdRequests, worstCaseReply} from '../../utils/api-mocks';
import {atLargeText, atUsualText, boxOf, brokenAmounts, layoutShifts} from '../../utils/layout';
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

for (const width of [320, 360, 390])
  for (const [text, atText] of [
    ['usual', atUsualText],
    ['large', atLargeText],
  ] as const)
    test(`at ${width}px with ${text} text a running month keeps the chart in place in every view and on a read day, and uncounted transactions end the breakdown`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 1000});
      let uncounted = 0;
      await worstCaseReply(page, '**/bank-transactions/spending-pace?**', async (route) => {
        const response = await route.fetch();
        const pace = (await response.json()) as ScopedSpendingPace;
        const excluded = {...pace.excluded, missingBaseAmount: uncounted};
        await fulfillJson<ScopedSpendingPace>(route, {...pace, excluded}, response);
      });
      await openReport(page, bankData, 'view=left-over');
      await atText(page, async () => {
        const region = page.getByRole('region', {name: / in November 2026$/});
        await expect(region.getByRole('slider')).toBeVisible();
        const placed = await reportPlaces(page);
        uncounted = 3;
        await reconnect(page);
        const note = page.getByRole('link', {name: '3 transactions not counted yet'});
        const rows = breakdownRows(page, 'In and out');
        await expect(note).toBeVisible();
        const [last, end] = [await boxOf(rows.last()), await boxOf(note)];
        expect(end.y).toBeGreaterThanOrEqual(last.y + last.height);
        const pair = await boxOf(region.getByRole('link', {name: /^Out so far/}));
        const sentence = await boxOf(viewed(page, 'left-over').delta);
        expect(sentence.y - (pair.y + pair.height)).toBeGreaterThanOrEqual(10);
        for (const tab of ['Spending', 'Income', 'Left over', 'Balance'] as const) {
          await showTab(page, tab).click();
          await expect(region.getByRole('slider')).toBeVisible();
          expect.soft(layoutShifts(placed, await reportPlaces(page)), tab).toEqual([]);
          await region.getByRole('slider').press('ArrowLeft');
          const reset = await boxOf(region.getByRole('button', {name: 'Reset'}));
          const read = await boxOf(
            region
              .getByText(/^-?€[\d,.]+$/)
              .filter({visible: true})
              .first(),
          );
          expect.soft(reset.y + reset.height / 2, tab).toBeGreaterThan(read.y);
          expect.soft(reset.y + reset.height / 2, tab).toBeLessThan(read.y + read.height);
          expect.soft(layoutShifts(placed, await reportPlaces(page)), `${tab}, read`).toEqual([]);
          await region.getByRole('button', {name: 'Reset'}).click();
        }
      });
    });

for (const width of [320, 360, 390, 1000])
  for (const [text, atText] of [
    ['usual', atUsualText],
    ['large', atLargeText],
  ] as const)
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
