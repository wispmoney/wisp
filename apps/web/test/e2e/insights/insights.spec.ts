import type {Page} from '@playwright/test';
import type {BankBalanceTrend, BankTransactionCashFlow, PeriodSpending} from '@wisp/contracts';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {SEEDED_TRANSACTION_YEAR_NOW} from '../../constants/seed.constants';
import {homeHistory, mockSyntheticHome} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {boxOf, swipeDrawerDown} from '../../utils/layout';

const figures = (page: Page) =>
  page.getByRole('region', {name: 'Cash flow'}).getByTestId('cash-flow-figure');

const escape = (text: string) => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function expectedFigures(flow: BankTransactionCashFlow, from: string, to: string) {
  const cents = (amount: string) => Math.round(Number(amount) * 100);
  const months = flow.periods.filter(
    (period) => period.start.slice(0, 7) >= from && period.start.slice(0, 7) <= to,
  );
  const income = months.reduce((sum, period) => sum + cents(period.income), 0);
  const spending = months.reduce((sum, period) => sum + cents(period.spending), 0);
  const whole = (value: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: flow.baseCurrency ?? 'EUR',
      maximumFractionDigits: 0,
    }).format(Math.abs(value) / 100);
  const sign = (value: number) => {
    if (value > 0) return '+';
    if (value < 0) return '−';
    return '';
  };
  const signed = (value: number) => `${sign(value)}${whole(value)}`;
  return [
    `In${signed(income)}`,
    `Out${whole(spending)}`,
    new RegExp(`^Kept${escape(signed(income - spending))}`),
  ];
}

const intervalResponse = (page: Page, path: string, interval = 'month') =>
  page.waitForResponse((response) => {
    const url = new URL(response.url());
    return url.pathname.endsWith(path) && url.searchParams.get('interval') === interval;
  });

const balanceLine = (page: Page) =>
  page.getByRole('region', {name: 'Balance over time'}).getByRole('img');

function expectedBalanceLine(trend: BankBalanceTrend, from: string, to: string) {
  const totals = trend.periods
    .filter((period) => period.end.slice(0, 7) >= from && period.end.slice(0, 7) <= to)
    .flatMap((period) => (period.total === null ? [] : [Number(period.total)]));
  const whole = (value: number) =>
    new Intl.NumberFormat('en-US', {
      style: 'currency',
      currency: trend.baseCurrency ?? 'EUR',
      maximumFractionDigits: 0,
    }).format(value);
  return `Total balance at each ${trend.interval} end, from ${whole(totals[0])} to ${whole(totals[totals.length - 1])}.`;
}

test.describe('Insights over the seeded history', () => {
  // The seeded clock's 1 October is a local date, so the calendar is pinned too.
  test.use({storageState: VERIFIED_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test.beforeEach(async ({page}) => {
    await page.clock.setFixedTime(SEEDED_TRANSACTION_YEAR_NOW);
  });

  test('the Cash flow tab follows the period kept in the address, and a month of a year opens as the period', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 1000});
    const cashFlow = intervalResponse(page, '/bank-transactions/cash-flow');
    const balances = intervalResponse(page, '/bank-transactions/balance-trend');
    const dayEnds = intervalResponse(page, '/bank-transactions/balance-trend', 'day');
    await page.goto('/insights');
    const flow = (await (await cashFlow).json()) as BankTransactionCashFlow;
    const trend = (await (await balances).json()) as BankBalanceTrend;

    await page.getByRole('radio', {name: 'Cash flow'}).click();
    await expect(page).toHaveURL('/insights?tab=cash');
    await expect(figures(page)).toHaveText(expectedFigures(flow, '2026-10', '2026-10'));
    const days = (await (await dayEnds).json()) as BankBalanceTrend;
    expect(days.periods.map((period) => period.end)).toEqual(['2026-10-01']);
    await expect(balanceLine(page)).toHaveAccessibleName(
      expectedBalanceLine(days, '2026-10', '2026-10'),
    );
    await expect(balanceLine(page).locator('[data-slot="lone-point"]')).toBeVisible();

    await page.getByRole('radio', {name: 'Year'}).click();
    await expect(page).toHaveURL('/insights?tab=cash&period=2026');
    await expect(figures(page)).toHaveText(expectedFigures(flow, '2026-01', '2026-10'));
    await expect(balanceLine(page)).toHaveAccessibleName(
      expectedBalanceLine(trend, '2026-01', '2026-10'),
    );
    // The running month continues the same curve, dashed from the last complete month.
    const lines = await balanceLine(page)
      .locator('path.recharts-area-curve:not([stroke="none"])')
      .evaluateAll((paths) =>
        paths.map((path) => ({
          d: path.getAttribute('d'),
          dashed: path.getAttribute('stroke-dasharray') !== null,
        })),
      );
    expect(lines.map(({dashed}) => dashed)).toEqual([false, true]);
    expect(lines[0].d).toBe(lines[1].d);

    const bars = page.getByRole('list', {name: /^In and out per month/});
    await expect(bars.getByRole('link', {name: /^September 2026:/})).toBeVisible();
    const tick = await boxOf(bars.getByText('Sep', {exact: true}));
    await page.mouse.click(tick.x + tick.width / 2, tick.y + tick.height / 2);
    await expect(page).toHaveURL('/insights?tab=cash&period=2026-09');
    await expect(figures(page)).toHaveText(expectedFigures(flow, '2026-09', '2026-09'));
    await page.reload();
    await expect(page.getByRole('radio', {name: 'Cash flow'})).toBeChecked();
    await expect(figures(page)).toHaveText(expectedFigures(flow, '2026-09', '2026-09'));
    await page.goBack();
    await expect(figures(page)).toHaveText(expectedFigures(flow, '2026-01', '2026-10'));
  });

  test('a year’s spending equals what its transactions add up to, and a category’s page leads to its months and merchants', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 1000});
    const cashFlow = intervalResponse(page, '/bank-transactions/cash-flow');
    const spendingRead = intervalResponse(page, '/bank-transactions/period-spending', 'year');
    await page.goto('/insights?period=2026');
    const flow = (await (await cashFlow).json()) as BankTransactionCashFlow;
    const spending = (await (await spendingRead).json()) as PeriodSpending;
    const whole = (cents: number) =>
      new Intl.NumberFormat('en-US', {
        style: 'currency',
        currency: flow.baseCurrency ?? 'EUR',
        maximumFractionDigits: 0,
      }).format(cents / 100);
    const spent = flow.periods
      .filter((period) => period.start >= '2026-01' && period.start < '2026-11')
      .reduce((sum, period) => sum + Math.round(Number(period.spending) * 100), 0);
    const figure = page.getByTestId('spending-figure');
    await expect(figure).toContainText(`Spent in 2026, up to 26 Aug${whole(spent)}`);

    const categories = page.getByRole('region', {name: 'By category'});
    await expect(categories.getByRole('listitem')).toHaveCount(spending.categories.length);
    const [top] = spending.categories;
    await categories.getByRole('listitem').first().getByRole('link').click();
    await expect(page).toHaveURL(`/insights/categories/${top.category}?period=2026`);
    await expect(page.getByTestId('category-figure').first()).toHaveText(
      `Spent${whole(Math.round(Number(top.spending) * 100))}`,
    );
    const transactions = page.getByRole('region', {name: 'Transactions'});
    const all = new URL(
      (await transactions.getByRole('link', {name: 'Open in Transactions'}).getAttribute('href'))!,
      page.url(),
    ).searchParams;
    expect(JSON.parse(all.get('categories')!)).toEqual([top.category]);

    const perMonth = page.getByRole('list', {name: /^Spent per month, .+ 2026 to October 2026$/});
    await expect(perMonth.getByRole('link', {name: /^September 2026:/})).toBeVisible();
    const caption = await boxOf(perMonth.getByText('Sep', {exact: true}));
    await page.mouse.click(caption.x + caption.width / 2, caption.y + caption.height / 2);
    await expect(page).toHaveURL('/insights/months/2026-09?period=2026');
    await expect(page.getByRole('article', {name: 'September 2026'})).toBeVisible();
    const previous = page.getByRole('button', {name: 'Previous month'});
    const next = page.getByRole('button', {name: 'Next month'});
    await previous.click();
    await expect(page).toHaveURL('/insights/months/2026-08?period=2026');
    await expect(page.getByRole('article', {name: 'August 2026'})).toBeVisible();
    await expect(previous).toBeDisabled();
    await next.click();
    await next.click();
    await expect(page).toHaveURL('/insights/months/2026-10?period=2026');
    const october = page.getByRole('article', {name: 'October 2026'});
    await expect(october.getByRole('region', {name: 'The month'})).toContainText('Kept so far');
    await expect(next).toBeDisabled();
    await page.getByRole('main').getByRole('link', {name: 'Insights', exact: true}).click();
    await expect(page).toHaveURL('/insights?period=2026');
    await expect(figure).toContainText('Spent in 2026');

    // A link to a month over Home opens the month's page.
    await page.goto('/?month=2026-08');
    await expect(page).toHaveURL('/insights/months/2026-08');
    await expect(page.getByRole('article', {name: 'August 2026'})).toBeVisible();
  });

  for (const {width, details} of [
    {width: 1440, details: 'complementary'},
    {width: 900, details: 'dialog'},
    {width: 390, details: 'dialog'},
  ] as const)
    test(`at ${width}px a merchant opens over the period from a category, and closes back to it`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 844});
      await page.goto('/insights/categories/UNCATEGORIZED?period=2026');
      const name = 'Long Merchant Name';
      await page
        .getByRole('region', {name: 'Top merchants'})
        .getByRole('button', {name: new RegExp(`^${name}`)})
        .click();
      const panel = page.getByRole(details, {name: 'Merchant'});
      await expect(panel.getByRole('heading', {name})).toBeVisible();
      await expect(page).toHaveURL(/\/insights\?period=2026&merchant=k_[0-9a-f]+$/);
      await page.reload();
      await expect(panel.getByRole('heading', {name})).toBeVisible();
      if (width === 390) {
        // The drawer takes drags once it has been open half a second, timed by the clock this spec holds still.
        await page.clock.setFixedTime(new Date(SEEDED_TRANSACTION_YEAR_NOW.getTime() + 1000));
        await swipeDrawerDown(page, panel);
      } else await panel.getByRole('button', {name: 'Close merchant'}).click();
      await expect(panel).toHaveCount(0);
      await expect(page).toHaveURL('/insights?period=2026');
    });
});

test.describe('Insights over a synthetic multi-year history', () => {
  // Every response is synthetic: these checks never read or mutate a shared API stack.
  test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

  const HIDDEN_ACCOUNT_ID = '00000000-0000-4000-8000-0000000000a2';

  test('over a multi-year history the figures, the balance line and the money flow cover the picked period', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 1000});
    const history = homeHistory();
    await mockSyntheticHome(page, {history});
    // A hidden account is listed with its balance but counted in no total; before 2025 only it has history.
    await page.route('**/bank-transactions/balance-trend?**', (route) => {
      const query = new URL(route.request().url()).searchParams;
      const trend =
        query.get('interval') === 'day'
          ? history.dayEnds(query.get('from')!, query.get('to')!, query.get('asOf')!)
          : history.trend;
      return fulfillJson(route, {
        ...trend,
        periods: trend.periods.map((period) => ({
          ...period,
          total: period.end < '2025-01-01' ? null : period.total,
          accounts: [
            ...period.accounts,
            {id: HIDDEN_ACCOUNT_ID, balance: '99999.00', ownBalance: '99999.00'},
          ],
        })),
      } satisfies BankBalanceTrend);
    });
    await page.goto('/insights?tab=cash&period=2025');

    await expect(figures(page)).toHaveText([
      'In+€40,000',
      'Out€24,000',
      'Kept+€16,00040% of income',
    ]);
    await expect(balanceLine(page)).toHaveAccessibleName(
      'Total balance at each month end, from €2,000 to €17,000.',
    );
    const flow = page.getByRole('region', {name: 'Where the money went'});
    await expect(flow.getByTestId('money-flow-target')).toHaveText([
      /^Housing and utilities€14,400 · 36%$/,
      /^Groceries€6,000 · 15%$/,
      /^Shopping€2,400 · 6%$/,
      /^Other \(3 categories\)€1,200 · 3%$/,
      /^Kept€16,000 · 40%$/,
    ]);

    await page.getByRole('button', {name: 'Next year'}).click();
    await page.getByRole('radio', {name: 'Month'}).click();
    await expect(page).toHaveURL('/insights?tab=cash');
    await expect(figures(page)).toHaveText(['In€0', 'Out€1,200', 'Kept−€1,200']);
    await expect(balanceLine(page)).toHaveAccessibleName(
      'Total balance at each day end, from €24,300 to €24,300.',
    );
    const days = page.getByRole('region', {name: 'Balance over time'}).getByRole('row');
    await expect(days).toHaveText([
      'DayBalanceChange',
      'Sun 1 Nov 2026€24,300.00—',
      'Mon 2 Nov 2026€24,300.00€0.00',
      'Tue 3 Nov 2026€24,300.00€0.00',
      'Wed 4 Nov 2026€24,300.00€0.00',
      'Thu 5 Nov 2026, so far€24,300.00€0.00',
    ]);

    await page.goto('/insights?tab=cash&period=2024');
    const balance = page.getByRole('region', {name: 'Balance over time'});
    await expect(
      balance.getByRole('heading', {name: 'No total balance for this period'}),
    ).toBeVisible();
    await expect(balanceLine(page)).toHaveCount(0);
  });
  for (const {period, address, line, held: heldInterval, after} of [
    {
      period: 'month',
      address: '',
      line: 'Total balance at each day end, from €24,300 to €24,300.',
      held: 'day',
      after: 'Tue 1 Dec 2026, so far€24,300.00—',
    },
    {
      period: 'year',
      address: '&period=2026',
      line: 'Total balance at each month end, from €18,000 to €24,300.',
      held: 'month',
      after: 'January 2026€18,000.00+€1,000.00',
    },
  ] as const) {
    test(`past midnight into a new month, the ${period} balance line waits for the new day's balances`, async ({
      page,
    }) => {
      await page.setViewportSize({width: 1440, height: 1000});
      await mockSyntheticHome(page, {clock: 'installed'});
      await page.clock.setSystemTime(new Date('2026-11-30T23:59:30+01:00'));
      await page.goto(`/insights?tab=cash${address}`);
      await expect(balanceLine(page)).toHaveAccessibleName(line);

      // The balances read as of 1 December wait until the spec lets them through, while the page turns to December.
      const held: (() => void)[] = [];
      await page.route('**/bank-transactions/balance-trend?**', async (route) => {
        const query = new URL(route.request().url()).searchParams;
        if (query.get('asOf') !== '2026-12-01' || query.get('interval') !== heldInterval)
          return route.fallback();
        await new Promise<void>((resolve) => held.push(resolve));
        await route.fallback();
      });
      const balance = page.getByRole('region', {name: 'Balance over time'});
      try {
        // The open tab's day timer turns the page to 1 December.
        await page.clock.fastForward(60_000);
        await expect.poll(() => held.length).toBe(1);
        await expect(balance).toHaveAttribute('aria-busy', 'true');
        await expect(balanceLine(page)).toHaveCount(0);
      } finally {
        held.forEach((release) => release());
      }
      await expect(balance.getByRole('row').nth(1)).toHaveText(after);
    });
  }
});
