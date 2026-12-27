import type {Page, Request} from '@playwright/test';
import type {BankConnection, ScopedBankBalanceTrend, ScopedSpendingPace} from '@wisp/contracts';

import {
  type CashFlowOptions,
  HOME_NOW,
  USUAL_SPENDING,
  cashFlowBankData,
  paid,
} from '../../data/home-bank-data.data';
import {expect, test, transactionList} from '../../fixtures';
import {fulfillJson, holdRequests, rateLimited, worstCaseReply} from '../../utils/api-mocks';
import {skipClock} from '../../utils/clock';
import {
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  expectLoaded,
  layoutShifts,
} from '../../utils/layout';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';
import {countAfterToasts} from '../../utils/toasts';
import {
  type BankData,
  breakdownRows,
  chosenAddress,
  compareWith,
  expectSpent,
  expectViewed,
  openTrends,
  pickComparison,
  showTab,
  shownPeriod,
  spent,
  viewed,
} from '../../utils/trends';

test.use({
  serviceWorkers: 'block',
  timezoneId: 'Europe/Amsterdam',
  viewport: {width: 1440, height: 1000},
});

const dayTable = (page: Page) => page.getByRole('table', {name: /by day|at the end of each/});

const MARCH = 'period=2026-03-01';

const open = (
  page: Page,
  bankData: BankData,
  address: string,
  options?: CashFlowOptions & {balance?: string},
) => openTrends(page, bankData, cashFlowBankData(options), `/trends?${address}`);

const linesOf = async (page: Page) => {
  const main = page.getByRole('main');
  await animationsSettled(main);
  return {
    line: (await boxOf(main.getByTestId('chart-room'))).y,
    heading: (await boxOf(main.getByRole('heading', {level: 2}).last())).y,
  };
};

const places = async (page: Page) => {
  await expectLoaded(page);
  return linesOf(page);
};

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
      await open(page, bankData, address);
      await expect(spent(page).amount).toBeVisible();
      const atSpending = await places(page);
      for (const [tab, view, rows] of [
        ['Income', 'income', 'From whom'],
        ['Left over', 'left-over', 'In and out'],
        ['Balance', 'balance', 'By account'],
      ] as const) {
        await showTab(page, tab).click();
        await expect(page.getByRole('region', {name: rows})).toBeVisible();
        await expect(viewed(page, view).chart).toBeVisible();
        expect.soft(layoutShifts(atSpending, await places(page)), tab).toEqual([]);
      }
    });

for (const width of [390, 1440])
  test(`at ${width}px the four views show one period, accounts, comparison and day, and switching moves neither the line nor the headings`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 1000});
    const {bankAccounts} = await bankData(cashFlowBankData());
    await page.clock.setFixedTime(HOME_NOW);
    const kept = `${MARCH}&${chosenAddress([bankAccounts[0].id])}&compare=lastYear&day=2026-03-12`;
    await page.goto(`/trends?${kept}`);
    await expectSpent(page, 'Spent, to 12 Mar', '€3,460.00', /than March 2025/);
    const atSpending = await places(page);

    await showTab(page, 'Income').click();
    await expectViewed(page, 'income', [
      'Income, to 12 Mar',
      '€0.00',
      /^Same as March 2025 March 2025 €0\.00\s*$/,
    ]);
    await expect(breakdownRows(page, 'From whom')).toHaveCount(1);
    expect(layoutShifts(atSpending, await places(page))).toEqual([]);
    const address = new URL(page.url()).searchParams;
    expect(Object.fromEntries(address)).toEqual({
      ...Object.fromEntries(new URLSearchParams(kept)),
      view: 'income',
    });

    await showTab(page, 'Left over').click();
    await expectViewed(page, 'left-over', [
      'Left over so far, to 12 Mar',
      '-€3,460.00',
      /less than March 2025/,
    ]);
    await expect(breakdownRows(page, 'In and out')).toHaveCount(2);
    expect(layoutShifts(atSpending, await places(page))).toEqual([]);

    await showTab(page, 'Balance').click();
    await expectViewed(page, 'balance', [
      'Balance on 12 Mar',
      '€15,540.00',
      /^€11,540\.00 more than on 31 Mar 2025/,
    ]);
    await expect(breakdownRows(page, 'By account')).toHaveCount(1);
    expect(layoutShifts(atSpending, await places(page))).toEqual([]);

    await page.goBack();
    await expect(showTab(page, 'Left over')).toHaveAttribute('aria-selected', 'true');
    await expect(viewed(page, 'left-over').label).toHaveText('Left over so far, to 12 Mar');
    await showTab(page, 'Spending').click();
    await expectSpent(page, 'Spent, to 12 Mar', '€3,460.00', /than March 2025/);
    expect(new URL(page.url()).searchParams.has('view')).toBe(false);
  });

test('income names who paid, reads each day, and opens the transactions it counts', async ({
  page,
  bankData,
}) => {
  await open(page, bankData, 'view=income&period=2025-06-01');
  const income = viewed(page, 'income');
  await expectViewed(page, 'income', [
    'Income',
    '€7,000.00',
    /^€4,000\.00 more than usual Usual €3,000\.00\s*$/,
  ]);
  await expect(breakdownRows(page, 'From whom')).toHaveText([
    /^Example Bonus.*57%.*€4,000\.00$/,
    /^Example Employer.*43%.*€3,000\.00$/,
  ]);

  await income.chart.press('ArrowLeft');
  await expectViewed(page, 'income', [
    'Income, to 29 Jun',
    '€7,000.00',
    'Only the total is compared with usual',
  ]);
  await pickComparison(page, 'Previous month');
  await expect(income.delta).toHaveText('€4,000.00 more than May May €3,000.00');
  await income.region.getByRole('button', {name: 'Day by day'}).click();
  await expect(dayTable(page).getByRole('row', {name: /^20 June/})).toContainText(
    '€4,000.00€4,000.00€0.00',
  );
  await page.keyboard.press('Escape');

  await breakdownRows(page, 'From whom').first().getByRole('link').click();
  await expect(transactionList(page).rows).toHaveCount(1);
  await expect(transactionList(page).rows).toContainText('Example Bonus');
  await page.goBack();
  await expect(showTab(page, 'Income')).toHaveAttribute('aria-selected', 'true');
  await expect(compareWith(page)).toHaveText('May');

  await income.figureLink.click();
  await expect(transactionList(page).rows).toHaveCount(2);
});

test('a running month leads with what came in and went out, and says what is left over only for a day', async ({
  page,
  bankData,
}) => {
  await open(page, bankData, 'view=left-over');
  const leftOver = viewed(page, 'left-over');
  await expect(leftOver.label).toHaveText('To 5 Nov');
  await expect(leftOver.region.getByRole('link', {name: /^(In|Out) so far/})).toHaveText([
    'In so far€0.00',
    'Out so far€1,200.00',
  ]);
  await expect(leftOver.figureLink).toHaveCount(0);
  await expect(leftOver.delta).toHaveText('Left over is compared once the month has ended');
  await expect(leftOver.chart).toHaveAttribute(
    'aria-valuetext',
    '5 November, -€1,200.00 left over',
  );

  await leftOver.chart.press('ArrowLeft');
  await expect(leftOver.label).toHaveText('Left over so far, to 4 Nov');
  await expect(leftOver.amount).toHaveText('-€1,200.00');
  await leftOver.chart.press('ArrowRight');
  await expect(leftOver.label).toHaveText('Left over so far, to 5 Nov');
  await expect(leftOver.amount).toHaveText('-€1,200.00');
  await leftOver.region.getByRole('button', {name: 'Reset'}).click();
  await expect(leftOver.label).toHaveText('To 5 Nov');

  await leftOver.region.getByRole('link', {name: /^Out so far/}).click();
  await expect(transactionList(page).summary).toContainText('Spent €1,200.00');
});

test('the first day of a running period can be read as what is left over', async ({
  page,
  bankData,
}) => {
  await open(page, bankData, 'view=left-over&interval=custom&period=2026-11-05&to=2026-11-10');
  const leftOver = viewed(page, 'left-over');
  await expect(leftOver.label).toHaveText('To 5 Nov');
  await leftOver.chart.click();
  await expect(leftOver.label).toHaveText('Left over so far, to 5 Nov');
  await expect(leftOver.amount).toHaveText('€0.00');
});

test('a small change is told by the income itself, and for left over by the larger of in and out', async ({
  page,
  bankData,
}) => {
  await open(page, bankData, `view=income&${MARCH}`, {
    spending: () => USUAL_SPENDING,
    income: (month) => ({'Example Employer': month === '2026-03' ? 105 : 100}),
  });
  await expectViewed(page, 'income', ['Income', '€105.00', /^€5\.00 more than usual/]);
  await showTab(page, 'Left over').click();
  await expectViewed(page, 'left-over', ['Left over', '-€1,895.00', /^About the same as usual/]);
});

test('an ended period says what was left over, compared as chosen, below zero too, and In and Out open their transactions', async ({
  page,
  bankData,
}) => {
  await open(page, bankData, `view=left-over&${MARCH}`);
  await expectViewed(page, 'left-over', [
    'Left over',
    '-€500.00',
    /^€1,500\.00 less than usual Usual €1,000\.00\s*$/,
  ]);
  await expect(breakdownRows(page, 'In and out')).toHaveText([
    /^In.*€3,000\.00$/,
    /^Out.*€3,500\.00$/,
  ]);
  await pickComparison(page, 'Same month last year');
  await expect(viewed(page, 'left-over').delta).toContainText('€1,500.00 less than March 2025');
  await breakdownRows(page, 'In and out').first().getByRole('link').click();
  await expect(transactionList(page).rows).toHaveCount(1);
  await expect(transactionList(page).rows).toContainText('Example Employer');
  await page.goBack();
  await expect(viewed(page, 'left-over').amount).toHaveText('-€500.00');
  await viewed(page, 'left-over').figureLink.click();
  await expect(transactionList(page).rows).toHaveCount(8);
});

test('data that stops inside an ended period says so, and dates the balance', async ({
  page,
  bankData,
}) => {
  const data = cashFlowBankData({
    through: '2026-09-20',
    spending: () => USUAL_SPENDING,
    income: () => ({'Example Employer': 3000}),
  });
  await openTrends(
    page,
    bankData,
    {...data, status: 'EXPIRED', syncStatus: 'EXPIRED'},
    '/trends?view=left-over&period=2026-09-01',
  );
  await expectViewed(page, 'left-over', [
    'Left over so far, to 20 Sep',
    '-€1,990.00',
    'Your data ends on 20 September',
  ]);
  await showTab(page, 'Balance').click();
  await expectViewed(page, 'balance', [
    'Balance on 20 Sep',
    '€24,300.00',
    /^€1,990\.00 less than on 31 Aug/,
  ]);
  await page.goto('/trends?view=balance');
  await expect(page.getByRole('region', {name: 'No data for November 2026 yet'})).toContainText(
    'Your data ends on 20 September 2026.',
  );
});

test('the balance is compared with the end of the period before or a year before, and an account opens from its row', async ({
  page,
  bankData,
}) => {
  await open(page, bankData, `view=balance&${MARCH}`);
  const balance = viewed(page, 'balance');
  await expectViewed(page, 'balance', [
    'Balance on 31 Mar',
    '€18,500.00',
    /^€500\.00 less than on 28 Feb 28 Feb €19,000\.00\s*$/,
  ]);
  await pickComparison(page, 'A year before');
  await expect(balance.delta).toHaveText(
    '€14,500.00 more than on 31 Mar 2025 31 Mar 2025 €4,000.00',
  );
  await balance.chart.press('ArrowLeft');
  await expect(balance.dayLink).toContainText('Transactions, 30 Mar');
  await balance.region.getByRole('button', {name: 'Day by day'}).click();
  await expect(dayTable(page).getByRole('row')).toHaveCount(32);
  await page.keyboard.press('Escape');

  await page.goto('/trends?view=balance&interval=year&period=2025-01-01');
  await expect(balance.label).toHaveText('Balance on 31 Dec 2025');
  await balance.chart.press('ArrowLeft');
  await expect(balance.label).toHaveText('Balance on 30 Nov 2025');
  await expect(balance.dayLink).toContainText('Transactions, 1 – 30 Nov 2025');
  await balance.region.getByRole('button', {name: 'Month by month'}).click();
  await expect(dayTable(page).getByRole('row')).toHaveCount(13);
  await page.keyboard.press('Escape');

  await breakdownRows(page, 'By account').getByRole('link').click();
  await expect(page).toHaveURL(/\/accounts\?accountId=/);
  await page.goBack();
  await expect(balance.label).toHaveText('Balance on 30 Nov 2025');
});

test('accounts current to different days give the balance on the day they all cover, and a long bank name is cut before the amount', async ({
  page,
  bankData,
}) => {
  await bankData(cashFlowBankData());
  await openTrends(
    page,
    bankData,
    {
      bankName: 'Example Cooperative Savings and Loan Association of the Whole Country',
      syncedAt: '2026-10-12T11:00:00.000Z',
      accounts: [
        {
          alias: 'Savings',
          balance: '1000.00',
          transactionsFetchedThrough: '2026-10-12',
          transactions: [paid('2024-12-10', '1000.00', 'Example Employer', 'INCOME')],
        },
      ],
    },
    '/trends?view=balance&period=2026-10-01',
  );
  await expect(viewed(page, 'balance').label).toHaveText('Balance on 12 Oct');
  await expect(breakdownRows(page, 'By account')).toHaveCount(2);
  const savings = breakdownRows(page, 'By account').filter({hasText: 'Example Cooperative'});
  const bankName = savings.getByText(/^Example Cooperative/);
  await expect(bankName).toHaveCSS('text-overflow', 'ellipsis');
  const name = await boxOf(bankName);
  const amount = await boxOf(savings.getByText('€1,000.00', {exact: true}).filter({visible: true}));
  expect(name.x + name.width).toBeLessThanOrEqual(amount.x);
});

test('an account with money before its history leaves the balance uncompared, and the line starts with it; a hidden one counts in none', async ({
  page,
  bankData,
}) => {
  const data = cashFlowBankData({balance: '23300.00'});
  data.accounts.push(
    {
      alias: 'Later account',
      balance: '1000.00',
      transactionsFetchedThrough: '2026-11-05',
      transactions: [paid('2026-10-10', '-10.00', 'Example Florist', 'GROCERIES')],
    },
    {
      alias: 'Hidden account',
      hidden: true,
      transactionsFetchedThrough: '2026-11-05',
      transactions: [
        paid('2024-12-05', '-10.00', 'Example Kiosk', 'GROCERIES'),
        paid('2026-10-10', '-10.00', 'Example Kiosk', 'GROCERIES'),
      ],
    },
  );
  await openTrends(page, bankData, data, '/trends?view=balance&period=2026-10-01');
  await expectViewed(page, 'balance', [
    'Balance on 31 Oct',
    '€25,500.00',
    'Not enough history to compare with 30 Sep',
  ]);
  await expect(breakdownRows(page, 'By account')).toHaveCount(2);
  const balance = viewed(page, 'balance');
  await balance.region.getByRole('button', {name: 'Day by day'}).click();
  const table = dayTable(page);
  await expect(table.getByRole('row', {name: /^10 October/})).toContainText('€');
  await expect(table.getByRole('row', {name: /^9 October/})).toContainText('No data');
  await page.keyboard.press('Escape');
  for (let day = 31; day > 10; day--) await balance.chart.press('ArrowLeft');
  await expect(balance.label).toHaveText('Balance on 10 Oct');
  const asked = page.waitForRequest(
    (request) => new URL(request.url()).pathname === '/bank-transactions',
  );
  await balance.dayLink.click();
  const {searchParams} = new URL((await asked).url());
  expect(searchParams.get('filter[date][from]')).toBe('2026-10-10');
  expect(searchParams.getAll('filter[bankAccountIds][]')).toHaveLength(2);
  await expect(transactionList(page).rows.filter({hasText: 'Example Florist'})).toHaveCount(1);
  await expect(transactionList(page).rows.filter({hasText: 'Example Kiosk'})).toHaveCount(0);
});

test('without an exchange rate for an account the balance says why it has no total, and the account keeps its own amount', async ({
  page,
  bankData,
}) => {
  let withoutRate = (_day: string) => true;
  await worstCaseReply(page, '**/bank-transactions/balance-trend?**', async (route) => {
    const response = await route.fetch();
    const trend = (await response.json()) as ScopedBankBalanceTrend;
    const periods = trend.periods.map((period) =>
      withoutRate(period.end)
        ? {
            ...period,
            total: null,
            accounts: period.accounts.map((account) => ({...account, balance: null})),
          }
        : period,
    );
    await fulfillJson<ScopedBankBalanceTrend>(route, {...trend, periods}, response);
  });
  await open(page, bankData, `view=balance&${MARCH}`);
  const {region, amount, chart, delta} = viewed(page, 'balance');
  await expect(region.getByTestId('chart-room')).toHaveText(
    'No total, because an exchange rate for EUR is missing',
  );
  await expect(chart).toHaveCount(0);
  await expect(delta).toHaveText('No total, because an exchange rate for EUR is missing');
  await expect(region).not.toContainText('18,500');
  await expect(breakdownRows(page, 'By account')).toContainText('€18,500.00');

  withoutRate = (day) => day === '2026-03-30';
  await page.reload();
  await expect(amount).toHaveText('€18,500.00');
  await chart.press('ArrowLeft');
  await expect(delta).toHaveText('No total, because an exchange rate for EUR is missing');
  await expect(region.locator('[data-chart-missing]')).toHaveCount(0);

  withoutRate = (day) => day === '2026-02-28';
  await page.reload();
  await expect(amount).toHaveText('€18,500.00');
  await expect(delta).toHaveText(
    'Not compared with 28 Feb, because an exchange rate for EUR is missing',
  );
});

test('when the banks can’t be read, every view still shows its figures, and an account in another currency only what is known of it', async ({
  page,
  bankData,
}) => {
  await worstCaseReply(page, '**/bank-connections', async (route) => {
    if (route.request().resourceType() === 'document') return route.fallback();
    const response = await route.fetch();
    const connections = (await response.json()) as BankConnection[];
    const inDollars = connections.map((connection) => ({
      ...connection,
      bankAccounts: connection.bankAccounts.map((account) =>
        account.alias === 'Dollars' ? {...account, currency: 'USD'} : account,
      ),
    }));
    await fulfillJson<BankConnection[]>(route, inDollars, response);
  });
  let failing = true;
  await rateLimited(page, '**/bank-connections', {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: (request) => failing && request.resourceType() !== 'document',
  });
  const data = cashFlowBankData();
  data.accounts.push({
    alias: 'Dollars',
    balance: '1000.00',
    transactionsFetchedThrough: '2026-11-05',
    transactions: [paid('2024-12-10', '1000.00', 'Example Employer', 'INCOME')],
  });
  await worstCaseReply(page, '**/bank-transactions/balance-trend?**', async (route) => {
    const response = await route.fetch();
    const trend = (await response.json()) as ScopedBankBalanceTrend;
    const periods = trend.periods.map((period) => ({
      ...period,
      total: '19400.00',
      accounts: period.accounts.map((account) =>
        account.ownBalance === '1000.00' ? {...account, balance: '900.00'} : account,
      ),
    }));
    await fulfillJson<ScopedBankBalanceTrend>(route, {...trend, periods}, response);
  });
  await openTrends(page, bankData, data, `/trends?view=left-over&${MARCH}`);
  await expect(viewed(page, 'left-over').amount).toHaveText('-€500.00');
  await showTab(page, 'Balance').click();
  await expect(viewed(page, 'balance').amount).toHaveText('€19,400.00');
  const rows = breakdownRows(page, 'By account');
  await expect(rows).toHaveCount(2);
  await expect(rows.first()).toContainText('€18,500.00');
  await expect(rows.last()).toContainText('€900.00');
  await expect(rows.last()).not.toContainText('1,000');
  const accounts = page.getByRole('region', {name: 'By account'});
  await expect(accounts).toContainText("Couldn't load your accounts' names and currencies.");
  expect(await countAfterToasts(page, page.getByText(/^Couldn't load/))).toBe(1);
  failing = false;
  await accounts.getByRole('button', {name: 'Try again'}).click();
  await expect(rows.last()).toContainText('$1,000.00');
  await expect(rows.last()).toContainText('€900.00');
});

test('days between two statements have no balance, neither end of a comparison lies in them, and an unfinished left over names them, also when spending cannot load', async ({
  page,
  freshAccount: _account,
}) => {
  await importStatements(page.request, [
    statementFile(
      'before.xml',
      camt053({
        opening: '4000.00',
        closing: '3960.00',
        entries: [
          {amount: '-41.00', day: '2026-10-04', info: 'Example Market'},
          {amount: '1.00', day: '2026-09-01', info: 'Example Interest'},
        ],
      }),
    ),
    statementFile(
      'after.xml',
      camt053({
        opening: '936.00',
        closing: '906.50',
        entries: [
          {amount: '-30.00', day: '2026-10-14', info: 'Example Cafe'},
          {amount: '0.50', day: '2026-10-07', info: 'Example Interest'},
        ],
      }),
    ),
  ]);
  await page.clock.setFixedTime(HOME_NOW);
  const gap = 'NL91 ABNA 0417 1643 00 has no data for';
  await page.goto('/trends?view=left-over&period=2026-10-01');
  await expect(viewed(page, 'left-over').delta).toHaveText(
    `Your data ends on 14 October ${gap} 5 – 6 Oct`,
  );

  let failing = false;
  await rateLimited(page, '**/bank-transactions/spending-pace?**', {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => failing,
  });
  await page.goto('/trends?view=balance&interval=custom&period=2026-10-07&to=2026-10-14');
  const balance = viewed(page, 'balance');
  await expect(balance.delta).toHaveText(`Not compared with 6 Oct. ${gap} 6 Oct`);
  await expect(breakdownRows(page, 'By account')).toContainText('€906.50');

  await page.goto('/trends?view=balance&interval=custom&period=2026-10-01&to=2026-10-05');
  await expect(balance.label).toHaveText('Balance on 5 Oct');
  await expect(balance.region).toContainText('No balance known for 5 October');
  await expect(breakdownRows(page, 'By account')).toContainText('Not known');
  await expect(breakdownRows(page, 'By account')).not.toContainText('€');

  failing = true;
  await page.goto('/trends?view=balance&period=2026-10-01');
  await expect(balance.delta).toHaveText(`Not compared with 30 Sep. ${gap} 5 – 6 Oct`);
  await balance.region.getByRole('button', {name: 'Day by day'}).click();
  await expect(dayTable(page).getByRole('row', {name: /^4 October/})).toContainText('€');
  await expect(dayTable(page).getByRole('row', {name: /^5 October/})).toContainText('No data');
});

for (const {view, choice, against, before} of [
  {view: 'income', choice: 'Same month last year', against: 'March 2025', before: 'as usual'},
  {view: 'balance', choice: 'A year before', against: '31 Mar 2025', before: 'less than'},
] as const)
  test(`offline, ${view} says it cannot be compared with a period that is not saved, compares once online, and the menu keeps the focus`, async ({
    page,
    context,
    bankData,
  }) => {
    await open(page, bankData, `view=${view}&${MARCH}`);
    const {region, delta} = viewed(page, view);
    await expect(delta).toContainText(before);
    await expectLoaded(page);
    await context.setOffline(true);
    await pickComparison(page, choice);
    await expect(region).toContainText(`Not compared with ${against}`);
    await expect(region).toContainText("Couldn't load the earlier amounts.");
    expect(await countAfterToasts(page, page.getByText(/^Couldn't load/))).toBe(1);
    await expect(compareWith(page)).toHaveText(against);
    await expect(compareWith(page)).toBeFocused();
    await context.setOffline(false);
    await expect(delta).toHaveText(new RegExp(`(as|than|than on) ${against}`));
    await expect(region).not.toContainText("Couldn't load");
    await expect(compareWith(page)).toBeFocused();
  });

for (const {view, nothing, title} of [
  {
    view: 'income',
    nothing: 'Your income appears here once your first transactions arrive.',
    title: 'No income for March 2020',
  },
  {
    view: 'left-over',
    nothing: 'What is left over appears here once your first transactions arrive.',
    title: 'No data for March 2020',
  },
  {
    view: 'balance',
    nothing: 'Your balance appears here once your first transactions arrive.',
    title: 'No balance for March 2020',
  },
] as const)
  test(`${view} without any history says so, and before it says when it starts`, async ({
    page,
    bankData,
  }) => {
    await openTrends(page, bankData, {accounts: [{}]}, `/trends?view=${view}`);
    await expect(page.getByRole('region', {name: 'No history yet'})).toContainText(nothing);
    await bankData(cashFlowBankData());
    await page.goto(`/trends?view=${view}&period=2020-03-01`);
    await expect(page.getByRole('region', {name: title})).toContainText(
      'Your data starts on 1 December 2024.',
    );
  });

for (const {what, view, path, says, stays} of [
  {
    what: 'who paid',
    view: 'income',
    path: 'breakdown',
    says: "Couldn't load who paid you",
    stays: '€3,000.00',
  },
  {
    what: 'the usual amount',
    view: 'income',
    path: 'summary',
    says: "Couldn't load the earlier amounts",
    stays: '€3,000.00',
  },
  {
    what: 'the balance',
    view: 'balance',
    path: 'balance-trend',
    says: "Couldn't load your balance",
    stays: '€18,500.00',
  },
] as const)
  test(`when ${what} cannot load, the line and headings stay in place and Try again fills it in`, async ({
    page,
    bankData,
  }) => {
    let failing = false;
    await rateLimited(page, `**/bank-transactions/${path}?**`, {
      body: {statusCode: 429, message: 'Too Many Requests'},
      when: () => failing,
    });
    await open(page, bankData, `view=${view}&${MARCH}`);
    const {amount, region} = viewed(page, view);
    const heading = page.getByRole('main').getByRole('heading', {level: 2}).last();
    await expect(amount).toHaveText(stays);
    const placesOf = async () => {
      await animationsSettled(page.getByRole('main'));
      return {top: (await boxOf(heading)).y, height: (await boxOf(region)).height};
    };
    await expectLoaded(page);
    const placed = await placesOf();
    failing = true;
    await page.reload();
    const main = page.getByRole('main');
    await expect(main.getByText(says)).toBeVisible();
    expect(await countAfterToasts(page, page.getByText(/^Couldn't load/))).toBe(1);
    expect(layoutShifts(placed, await placesOf())).toEqual([]);
    failing = false;
    await main.getByRole('button', {name: 'Try again'}).click();
    await expect(main.getByText(says)).toHaveCount(0);
    await expect(amount).toHaveText(stays);
  });

const asksForDecember = (request: Request) =>
  new URL(request.url()).searchParams.get('asOf') === '2026-12-01';

test('past midnight into a new month, no figure of the month before stands under the new one', async ({
  page,
  bankData,
}) => {
  await bankData(cashFlowBankData());
  await page.clock.install({time: HOME_NOW});
  await page.clock.setSystemTime(new Date('2026-11-30T23:59:30+01:00'));
  await page.goto('/trends?view=left-over');
  const spentSoFar = viewed(page, 'left-over').region.getByRole('link', {name: /^Out so far/});
  await expect(spentSoFar).toContainText('€1,200.00');

  const release = await holdRequests(
    page,
    /\/bank-transactions\/(balance-trend|spending-pace|period-spending)\?/,
    {when: asksForDecember},
  );
  try {
    await skipClock(page, 60_000);
    await expect(shownPeriod(page, 'December 2026')).toBeVisible();
    await expect(spentSoFar).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByRole('region', {name: 'No data for December 2026 yet'})).toBeVisible();
});

test('nothing moves while the next visit to a view loads', async ({page, bankData}) => {
  await open(page, bankData, `view=income&${MARCH}`);
  await expect(breakdownRows(page, 'From whom')).toHaveCount(1);
  await expect(spent(page).chart).toHaveCount(0);
  const loaded = await places(page);
  const release = await holdRequests(
    page,
    /\/bank-transactions\/(spending-pace|period-spending|summary|breakdown)\?/,
  );
  try {
    await page.reload();
    await expect(page.getByText('Loading who paid you')).toBeAttached();
    expect(layoutShifts(loaded, await linesOf(page))).toEqual([]);
  } finally {
    release();
  }
  await expect(breakdownRows(page, 'From whom')).toHaveCount(1);
  expect(layoutShifts(loaded, await places(page))).toEqual([]);
});

for (const width of [320, 360, 390])
  for (const [text, atText] of [
    ['usual', atUsualText],
    ['large', atLargeText],
  ] as const)
    test(`at ${width}px with ${text} text a running month with uncounted transactions keeps the chart in place in every view and on a read day`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 1000});
      await worstCaseReply(page, '**/bank-transactions/spending-pace?**', async (route) => {
        const response = await route.fetch();
        const pace = (await response.json()) as ScopedSpendingPace;
        const excluded = {...pace.excluded, missingBaseAmount: 3};
        await fulfillJson<ScopedSpendingPace>(route, {...pace, excluded}, response);
      });
      await open(page, bankData, 'view=left-over');
      await atText(page, async () => {
        const region = page.getByRole('region', {name: / in November 2026$/});
        const uncounted = region.getByRole('link', {name: '3 transactions not counted yet'});
        await expect(uncounted).toBeVisible();
        const placed = await places(page);
        const pair = await boxOf(region.getByRole('link', {name: /^Out so far/}));
        const sentence = await boxOf(viewed(page, 'left-over').delta);
        expect(pair.y + pair.height).toBeLessThanOrEqual(sentence.y);
        for (const tab of ['Spending', 'Income', 'Left over', 'Balance'] as const) {
          await showTab(page, tab).click();
          await expect(region.getByRole('slider')).toBeVisible();
          expect.soft(layoutShifts(placed, await places(page)), tab).toEqual([]);
          await region.getByRole('slider').press('ArrowLeft');
          await expect(region.getByRole('button', {name: 'Reset'})).toBeVisible();
          expect.soft(layoutShifts(placed, await places(page)), `${tab}, read`).toEqual([]);
          await region.getByRole('button', {name: 'Reset'}).click();
        }
      });
    });
