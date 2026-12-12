import type {Page} from '@playwright/test';
import type {BankBalanceTrend, PeriodSpending} from '@wisp/contracts';

import {
  EMPLOYER,
  HOME_CONNECTION,
  type HomeHistoryOptions,
  USUAL_SPENDING,
  homeHistory,
  mockSyntheticHome,
} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {boxOf} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

// Every response is synthetic: these checks never read or mutate a shared API stack.
test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

const leftOver = (page: Page) => page.getByTestId('left-over-figure');
const balance = (page: Page) => page.getByTestId('balance-figure');
const chart = (page: Page) => page.getByRole('region', {name: 'Left over each month'});
const months = (page: Page) => chart(page).getByTestId('left-over-month');
const reading = (page: Page) => chart(page).getByTestId('left-over-reading');
const balanceRegion = (page: Page) => page.getByRole('region', {name: 'Balance', exact: true});
const moneyFlow = (page: Page) => page.getByRole('region', {name: /^Where the money went/});

const open = async (page: Page, address = '', options: HomeHistoryOptions = {}) => {
  await mockSyntheticHome(page, {history: homeHistory(options)});
  await page.goto(`/insights?tab=cash${address}`);
};

test('a running month shows what it spent so far and the last complete month’s money flow, whose nodes open that month', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await open(page);

  await expect(page.getByTestId('spending-figure')).toHaveText(
    'Spent in November 2026 so far, to 5 Nov€1,200About the same as usual by 5 Nov',
  );
  await expect(balance(page)).toHaveText('Balance€24,300+€9,300 since 31 Oct 2025');

  await expect(months(page)).toHaveCount(12);
  await expect(months(page).first()).toContainText('Dec');
  const november = chart(page).getByRole('link', {name: /^November 2026/});
  await expect(november).toHaveAccessibleName(
    'November 2026, so far: −€1,200 left over, €0 in, €1,200 out',
  );
  await november.hover();
  await expect(reading(page)).toHaveText('November 2026 · so farLeft over−€1,200In€0Out€1,200');
  await chart(page)
    .getByRole('link', {name: 'March 2026: −€500 left over, €3,000 in, €3,500 out'})
    .focus();
  await page.mouse.move(0, 0);
  await expect(reading(page)).toHaveText('March 2026Left over−€500In€3,000Out€3,500');
  await page.keyboard.press('Escape');
  await expect(
    chart(page)
      .getByRole('table')
      .getByRole('row', {name: /^March 2026/}),
  ).toHaveText('March 2026−€500€3,000€3,500');
  await expect(reading(page)).toHaveCount(0);

  const flow = moneyFlow(page);
  await expect(flow.getByRole('heading')).toHaveText('Where the money went · October 2026');
  await expect(flow).toContainText('November shows once it ends.');
  await expect(flow).toContainText('Came in €3,000');
  await expect(flow).toContainText('Went out €2,000');
  await expect(flow.getByTestId('money-flow-source')).toHaveText(['Example Employer€3,000']);
  await expect(flow.getByTestId('money-flow-target')).toHaveText([
    'Housing and utilities€1,200 · 40%',
    'Groceries€500 · 17%',
    'Shopping€200 · 7%',
    'Transportation€60 · 2%',
    'Entertainment€30 · 1%',
    'Health and fitness€10 · <1%',
    'Left over€1,000 · 33%',
  ]);

  const strength = (node: string) =>
    flow
      .locator(`[data-testid="money-flow-band"][data-node="${node}"]`)
      .evaluate((band) => Number(band.getAttribute('fill-opacity')));
  const atRest = await strength('GROCERIES');
  const groceries = flow.getByRole('link', {name: /^Groceries/});
  await groceries.focus();
  await expect.poll(() => strength('GROCERIES')).toBeGreaterThan(atRest);
  expect(await strength('SHOPPING')).toBeLessThan(atRest);
  await flow.getByText('Left over').hover();
  await expect.poll(() => strength('left-over')).toBeGreaterThan(atRest);
  expect(await strength('GROCERIES')).toBeLessThan(atRest);

  await groceries.click();
  await expect(page).toHaveURL('/insights/categories/GROCERIES?period=2026-10&tab=cash');
  await page.goBack();
  await flow.getByRole('link', {name: /^Example Employer/}).click();
  await expect(page).toHaveURL(/\/transactions\?/);
  const search = new URL(page.url()).searchParams;
  expect(search.get('merchantGroup')).toBe(EMPLOYER);
  expect(JSON.parse(search.get('cashFlows')!)).toEqual(['INCOME']);
  expect(search.get('date')).toMatch(/2026-10-01.*2026-10-31|2026-09-30T22.*2026-10-30T23/);
});

test('a month opened from the chart becomes the period, compared as chosen, and a year adds up its months', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await open(page);

  await chart(page)
    .getByRole('link', {name: /^March 2026/})
    .click();
  await expect(page).toHaveURL('/insights?tab=cash&period=2026-03');
  await expect(leftOver(page)).toHaveText('Left over in March 2026−€500€1,500 less than usual');
  await expect(balance(page)).toHaveText('Balance on 31 Mar 2026€18,500+€14,500 since 31 Mar 2025');
  await expect(months(page).last()).toContainText('Mar');
  await expect(moneyFlow(page).getByRole('heading')).toHaveText(
    'Where the money went · March 2026',
  );
  await expect(moneyFlow(page).getByTestId('money-flow-source')).toHaveText([
    'Example Employer€3,000',
    'From your balance€500',
  ]);
  await expect(moneyFlow(page)).not.toContainText('shows once it ends');

  await page.getByRole('combobox', {name: 'Compare with'}).click();
  await page.getByRole('option', {name: 'Same month last year'}).click();
  await expect(page).toHaveURL('/insights?tab=cash&period=2026-03&compare=lastYear');
  await expect(leftOver(page)).toContainText('€1,500 less than March 2025');

  await page.getByRole('radio', {name: 'Year'}).click();
  await expect(page).toHaveURL('/insights?tab=cash&period=2026&compare=lastYear');
  await expect(page.getByTestId('spending-figure')).toContainText('Spent in 2026 so far, to 5 Nov');
  await expect(moneyFlow(page).getByRole('heading')).toHaveText('Where the money went · 2025');
  await expect(moneyFlow(page)).toContainText('2026 shows once it ends.');
  await expect(months(page).last()).toContainText('Nov');
  await page.getByRole('button', {name: 'Previous year'}).click();
  await expect(leftOver(page)).toHaveText(
    'Left over in 2025+€16,000Not enough history to compare with usual',
  );
  await expect(months(page).last()).toContainText('Dec');
  await moneyFlow(page)
    .getByRole('link', {name: /^Groceries/})
    .click();
  await expect(page).toHaveURL(
    '/insights/categories/GROCERIES?period=2025&compare=lastYear&tab=cash',
  );
  await page.getByRole('radio', {name: '6 months'}).click();
  await expect(page).toHaveURL(
    '/insights/categories/GROCERIES?period=6m&compare=lastYear&tab=cash',
  );
  await page.goBack();
  await page.getByRole('main').getByRole('link', {name: 'Insights', exact: true}).click();
  await expect(page).toHaveURL('/insights?tab=cash&period=2025&compare=lastYear');
});

test('a new owner sees empty slots before the data starts, no usual and no balance change', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await open(page, '', {
    firstMonth: '2026-09',
    covered: (month) => (month === '2026-09' ? 'part' : undefined),
  });
  await expect(months(page)).toHaveCount(12);
  expect(
    await months(page).evaluateAll((all) => all.map((item) => item.getAttribute('data-state'))),
  ).toEqual([...Array<string>(9).fill('empty'), 'part', 'whole', 'running']);
  await expect(chart(page).getByRole('link')).toHaveCount(3);
  await expect(chart(page).getByRole('link', {name: /^September 2026/})).toHaveAccessibleName(
    'September 2026, so far: +€1,000 left over, €3,000 in, €2,000 out',
  );
  // Spending came before this month's income, and no month that ended was short: the outline has room under zero.
  const october = await boxOf(months(page).nth(10).getByTestId('left-over-bar'));
  const running = await boxOf(months(page).last().getByTestId('left-over-bar'));
  const label = await boxOf(months(page).last().getByText('Nov'));
  expect(running.y).toBeGreaterThanOrEqual(october.y + october.height - 1);
  expect(running.y + running.height).toBeLessThanOrEqual(label.y);
  await expect(chart(page).getByTestId('usual-line')).toHaveCount(0);
  await expect(balance(page)).toHaveText('Balance€800');
  await expect(moneyFlow(page).getByRole('heading')).toHaveText(
    'Where the money went · October 2026',
  );
});

test('a month or year the data covers in part gives its place to the last complete one, or to why none shows', async ({
  page,
}) => {
  await open(page, '&period=2026-09', {
    firstMonth: '2026-07',
    covered: (month) => (month === '2026-09' || month === '2026-07' ? 'part' : undefined),
  });
  await expect(moneyFlow(page).getByRole('heading')).toHaveText(
    'Where the money went · August 2026',
  );
  await expect(moneyFlow(page)).toContainText('Your data covers only part of September 2026.');
  await expect(moneyFlow(page).getByTestId('money-flow-target').first()).toContainText(
    'Housing and utilities',
  );

  await page.goto('/insights?tab=cash&period=2026-07');
  await expect(moneyFlow(page).getByRole('heading')).toHaveText('Where the money went');
  await expect(moneyFlow(page)).toContainText('Your data covers only part of July 2026.');
  await expect(moneyFlow(page).getByTestId('money-flow-target')).toHaveCount(0);

  await page.goto('/insights?tab=cash&period=2026');
  await expect(moneyFlow(page)).toContainText('2026 shows once it ends.');
  await expect(moneyFlow(page).getByTestId('money-flow-target')).toHaveCount(0);
});

test('with only a running month there is no money flow yet, and the page says when there will be', async ({
  page,
}) => {
  await open(page, '', {firstMonth: '2026-11'});
  await expect(moneyFlow(page).getByRole('heading')).toHaveText('Where the money went');
  await expect(moneyFlow(page)).toContainText('November shows once it ends.');
  await expect(moneyFlow(page).getByTestId('money-flow-target')).toHaveCount(0);
});

for (const {august, line} of [
  {august: 'part', line: 0},
  {august: 'whole', line: 1},
] as const)
  test(`the usual line ${line ? 'shows from' : 'waits for'} three complete months, with ${august === 'part' ? 'two and a part' : 'three'}`, async ({
    page,
  }) => {
    await open(page, '', {
      firstMonth: '2026-08',
      covered: (month) => (month === '2026-08' ? august : undefined),
    });
    await expect(months(page).last()).toHaveAttribute('data-state', 'running');
    await expect(chart(page).getByTestId('usual-line')).toHaveCount(line);
    await expect(chart(page).getByText('In a usual month, +€1,000 is left over.')).toHaveCount(
      line,
    );
  });

test('a period before the cash flow history says how far it goes back', async ({page}) => {
  const history = homeHistory();
  await mockSyntheticHome(page, {history});
  await page.route('**/bank-transactions/period-spending?**', (route) =>
    fulfillJson(route, {
      ...history.periodSpendingOf('month', '2026-03-01', '2026-11-05'),
      firstDate: '2006-01-01',
    } satisfies PeriodSpending),
  );
  await page.goto('/insights?tab=cash&period=2006-12');
  await expect(page.getByRole('main')).toContainText(
    'No cash flow for December 2006Cash flow goes back to 2007.',
  );
  await expect(leftOver(page)).toHaveCount(0);
});

test('when the banks can’t be read, Cash flow and Spending still show', async ({page}) => {
  await mockSyntheticHome(page);
  await page.route('**/bank-connections', (route) =>
    route.request().resourceType() === 'document'
      ? route.fallback()
      : fulfillJson(route, {message: 'Too Many Requests'}, 429),
  );
  await page.goto('/insights?tab=cash&period=2026-03');
  await expect(leftOver(page)).toContainText('−€500');
  await page.getByRole('radio', {name: 'Spending'}).click();
  await expect(page.getByTestId('spending-figure')).toContainText('March 2026');
  await expect(page.getByRole('region', {name: 'By category'})).toContainText('Groceries');
});

test('one extreme month is cut at its end, so the other months stay readable', async ({page}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await open(page, '', {
    income: (month) => ({[EMPLOYER]: month === '2026-07' ? 200_000 : 3000}),
  });
  const bar = (month: string) =>
    chart(page)
      .getByRole('listitem')
      .filter({has: page.getByRole('link', {name: new RegExp(`^${month} 2026`)})})
      .getByTestId('left-over-bar');
  const extreme = bar('July');
  await expect(extreme).toHaveAttribute('data-cut', 'true');
  await expect(bar('August')).not.toHaveAttribute('data-cut');
  const [tall, other] = [await boxOf(extreme), await boxOf(bar('August'))];
  expect(other.height).toBeGreaterThan(tall.height / 2);
  await expect(extreme).toHaveCSS('mask-image', /linear-gradient/);
  // Usual, which July lifts past the scale, stands at its edge: only July reaches it.
  expect((await boxOf(chart(page).getByTestId('usual-line'))).y).toBeCloseTo(tall.y, 0);
  await expect(
    chart(page).getByRole('link', {
      name: 'July 2026: +€198,000 left over, €200,000 in, €2,000 out',
    }),
  ).toBeVisible();
});

test('when the data stops, later months are empty, the last whole month is drawn and the balance is dated', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  const options: HomeHistoryOptions = {
    spending: (month) => (month > '2026-09' ? {} : {...USUAL_SPENDING}),
    income: (month) => (month >= '2026-09' ? {} : {[EMPLOYER]: 3000}),
    covered: (month) => {
      if (month > '2026-09') return 'none';
      return month === '2026-09' ? 'part' : undefined;
    },
  };
  const history = homeHistory(options);
  await mockSyntheticHome(page, {
    history,
    connections: [
      {...HOME_CONNECTION, status: 'EXPIRED', lastSuccessfulSyncAt: '2026-09-20T11:00:00.000Z'},
    ],
  });
  await page.route('**/bank-transactions/period-spending?**', (route) =>
    fulfillJson(route, {
      ...history.periodSpendingOf('month', '2026-11-01', '2026-11-05'),
      through: null,
      lastCoveredDay: '2026-09-20',
      comparisons: {usual: null, previous: null, lastYear: null},
    } satisfies PeriodSpending),
  );
  await page.goto('/insights?tab=cash');
  await expect(page.getByRole('region', {name: 'No data for November 2026 yet'})).toContainText(
    'Your data runs to 20 September 2026.',
  );
  // The change covers the year up to the balance's own day, not up to the month shown.
  await expect(balance(page)).toContainText('Balance on 20 Sep 2026');
  await expect(balance(page)).toContainText('since 31 Aug 2025');
  await expect(
    balanceRegion(page)
      .getByRole('table', {name: 'Balance at the end of each month'})
      .getByRole('row')
      .last(),
  ).toContainText('30 Sep 2026');
  expect(
    await months(page).evaluateAll((all) =>
      all.slice(-4).map((item) => item.getAttribute('data-state')),
    ),
  ).toEqual(['whole', 'part', 'empty', 'running']);
  await expect(moneyFlow(page).getByRole('heading')).toHaveText(
    'Where the money went · August 2026',
  );
});

test('beside an account imported long ago, the balance is dated by that one and its change names the 12 months to today', async ({
  page,
}) => {
  await mockSyntheticHome(page, {
    connections: [
      HOME_CONNECTION,
      {
        ...HOME_CONNECTION,
        id: '00000000-0000-4000-8000-0000000000c2',
        provider: 'file',
        lastSyncedAt: null,
        lastSuccessfulSyncAt: null,
        nextSyncAt: null,
        bankAccounts: HOME_CONNECTION.bankAccounts.map((account) => ({
          ...account,
          id: '00000000-0000-4000-8000-0000000000a2',
          balanceUpdatedAt: '2026-04-12T00:00:00.000Z',
        })),
      },
    ],
  });
  await page.goto('/insights?tab=cash');
  await expect(balance(page)).toHaveText(
    'Balance on 12 Apr 2026€24,300+€9,300 from 31 Oct 2025 to 5 Nov 2026',
  );
  await expect(
    balanceRegion(page)
      .getByRole('table', {name: 'Balance at the end of each month'})
      .getByRole('row')
      .last(),
  ).toContainText('€24,300');
});

test('an account that held money before its history starts leaves no change over the year, and the line starts with it', async ({
  page,
}) => {
  const history = homeHistory();
  await mockSyntheticHome(page, {history});
  await page.route('**/bank-transactions/balance-trend?**', (route) =>
    fulfillJson(route, {
      ...history.trend,
      periods: history.trend.periods.map((period) => ({
        ...period,
        unknownBalances: period.end < '2026-08-01' ? 1 : 0,
      })),
    } satisfies BankBalanceTrend),
  );
  await page.goto('/insights?tab=cash');
  await expect(balance(page)).toHaveText('Balance€24,300');
  await expect(
    balanceRegion(page)
      .getByRole('table', {name: 'Balance at the end of each month'})
      .getByRole('rowheader'),
  ).toHaveText(['31 Aug 2026', '30 Sep 2026', '31 Oct 2026', '5 Nov 2026']);
});

test('hidden accounts count in no balance, and a month none is known for shows none', async ({
  page,
}) => {
  const history = homeHistory();
  await mockSyntheticHome(page, {history});
  await page.route('**/bank-transactions/balance-trend?**', (route) =>
    fulfillJson(route, {
      ...history.trend,
      periods: history.trend.periods.map((period) => ({
        ...period,
        total: period.end < '2026-01-01' ? null : period.total,
        accounts: [
          ...period.accounts,
          {
            id: '00000000-0000-4000-8000-0000000000a2',
            balance: '99999.00',
            ownBalance: '99999.00',
          },
        ],
      })),
    } satisfies BankBalanceTrend),
  );
  await page.goto('/insights?tab=cash');
  await expect(balance(page)).toHaveText('Balance€24,300');
  await page.goto('/insights?tab=cash&period=2025');
  await expect(balance(page)).toHaveText('Balance on 31 Dec 2025—');
});

test.describe('on a touch screen', () => {
  test.use({hasTouch: true});

  test('a wide chart’s first tap reads a month out and the second opens it', async ({page}) => {
    await page.setViewportSize({width: 1024, height: 1000});
    await open(page);
    const july = chart(page).getByRole('link', {name: /^July 2026/});
    await july.tap();
    await expect(reading(page)).toContainText('July 2026');
    await expect(page).toHaveURL('/insights?tab=cash');
    await july.tap();
    await expect(page).toHaveURL('/insights?tab=cash&period=2026-07');
  });

  test('on a phone a tap or an arrow key reads a month out, and both sides of the money flow open their lists', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await open(page);
    const slider = chart(page).getByRole('slider', {name: 'Left over per month'});
    await expect(slider).toHaveAttribute(
      'aria-valuetext',
      'November 2026, so far: −€1,200 left over, €0 in, €1,200 out',
    );
    const table = chart(page).getByRole('table', {name: 'Left over per month'});
    await expect(table.getByRole('row')).toHaveCount(13);
    await expect(table.getByRole('row', {name: /^March 2026/})).toHaveText(
      'March 2026−€500€3,000€3,500',
    );
    const march = await boxOf(months(page).nth(3));
    await page.touchscreen.tap(march.x + march.width / 2, march.y + march.height / 2);
    await expect(reading(page)).toHaveText('March 2026Left over−€500In€3,000Out€3,500');
    await slider.press('ArrowRight');
    await expect(reading(page)).toContainText('April 2026');
    await expect(slider).toHaveAttribute(
      'aria-valuetext',
      'April 2026: +€1,000 left over, €3,000 in, €2,000 out',
    );
    await page.keyboard.press('Escape');
    await expect(reading(page)).toHaveCount(0);

    await expect(moneyFlow(page)).toContainText('Came in €3,000');
    await expect(moneyFlow(page).getByRole('link', {name: /^Example Employer/})).toHaveAttribute(
      'href',
      /merchantGroup=/,
    );
    const groceries = moneyFlow(page).getByRole('link', {name: /^Groceries/});
    await groceries.evaluate((link) => link.scrollIntoView({block: 'center'}));
    const link = await boxOf(groceries);
    await page.touchscreen.tap(link.x + link.width / 2, link.y + link.height / 2);
    await expect(page).toHaveURL('/insights/categories/GROCERIES?period=2026-10&tab=cash');
  });
});

for (const width of [1440, 390])
  test(`at ${width}px nothing moves while the next visit to Cash flow loads`, async ({page}) => {
    await page.setViewportSize({width, height: 900});
    await open(page, '&period=2026-03');
    await expect(moneyFlow(page).getByTestId('money-flow-target')).toHaveCount(6);
    const places = async () => {
      const main = page.getByRole('main');
      const headings = await main
        .getByRole('heading')
        .evaluateAll((all) =>
          all.map((heading) => [heading.textContent, heading.getBoundingClientRect().top]),
        );
      const {height} = await boxOf(moneyFlow(page));
      return {headings, height: Math.round(height)};
    };
    const loaded = await places();
    expect(loaded.headings).toHaveLength(3);

    let release = () => {};
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(
      /\/bank-transactions\/(period-spending|cash-flow|balance-trend|breakdown)\?/,
      async (route) => {
        await held;
        await route.fallback();
      },
    );
    try {
      await page.reload();
      await expect(leftOver(page)).toHaveAttribute('aria-busy', 'true');
      await expect(moneyFlow(page).locator('[aria-busy="true"]')).toBeVisible();
      expect(await places()).toEqual(loaded);
    } finally {
      release();
    }
    await expect(moneyFlow(page).getByTestId('money-flow-target')).toHaveCount(6);
    expect(await places()).toEqual(loaded);
  });

for (const {part, path, says, other} of [
  {
    part: 'the history',
    path: 'cash-flow',
    says: ["Couldn't load your cash flow", "Couldn't load where the money went"],
    other: balanceRegion,
  },
  {part: 'the balance', path: 'balance-trend', says: ["Couldn't load your balance"], other: chart},
  {
    part: 'the money flow',
    path: 'breakdown',
    says: ["Couldn't load where the money went"],
    other: chart,
  },
])
  test(`when ${part} cannot load, the rest stays and Try again fills it in`, async ({page}) => {
    await mockSyntheticHome(page);
    let failing = true;
    await page.route(`**/bank-transactions/${path}?**`, (route) =>
      failing ? fulfillJson(route, {message: 'Too Many Requests'}, 429) : route.fallback(),
    );
    await page.goto('/insights?tab=cash&period=2026-03');
    const alerts = page.getByRole('alert');
    await expect(alerts).toHaveText(says.map((text) => new RegExp(`^${text}`)));
    for (const text of says) expect(await countAfterToasts(page, page.getByText(text))).toBe(1);
    await expect(other(page).locator('[aria-busy="true"]')).toHaveCount(0);
    failing = false;
    await alerts.last().getByRole('button', {name: 'Try again'}).click();
    await expect(alerts).toHaveCount(0);
    await expect(leftOver(page)).toContainText('−€500');
    await expect(balance(page)).toContainText('€18,500');
    await expect(moneyFlow(page).getByTestId('money-flow-target')).toHaveCount(6);
  });

test('past midnight into a new month, no figure of the month before stands under the new one', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await mockSyntheticHome(page, {clock: 'installed'});
  await page.clock.setSystemTime(new Date('2026-11-30T23:59:30+01:00'));
  await page.goto('/insights?tab=cash');
  await expect(balance(page)).toContainText('€24,300');
  const balanceSection = balanceRegion(page);

  const held: (() => void)[] = [];
  await page.route('**/bank-transactions/balance-trend?**', async (route) => {
    if (new URL(route.request().url()).searchParams.get('asOf') !== '2026-12-01')
      return route.fallback();
    await new Promise<void>((resolve) => held.push(resolve));
    await route.fallback();
  });
  try {
    // The open tab's day timer turns the page to 1 December.
    await page.clock.fastForward(60_000);
    await expect.poll(() => held.length).toBe(1);
    await expect(page.getByTestId('spending-figure')).toContainText('December 2026');
    await expect(balanceSection).toHaveAttribute('aria-busy', 'true');
    await expect(balance(page)).not.toContainText('€');
  } finally {
    held.forEach((release) => release());
  }
  await expect(balanceSection).not.toHaveAttribute('aria-busy');
});
