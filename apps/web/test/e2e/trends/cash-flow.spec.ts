import type {Page, Request} from '@playwright/test';
import type {TestBankDataRequest} from '@wisp/contracts';

import {
  type CashFlowOptions,
  HOME_NOW,
  USUAL_SPENDING,
  cashFlowBankData,
  cashFlowRows,
  paid,
  startingOn,
} from '../../data/home-bank-data.data';
import {expect, test, transactionList} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {skipClock} from '../../utils/clock';
import {boxOf} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import {
  choosePeriod,
  leftOverFigure,
  pickComparison,
  showTab,
  shownPeriod,
  spentFigure,
  startMonthOn,
} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const balanceRegion = (page: Page) => page.getByRole('region', {name: 'Balance', exact: true});
const balance = (page: Page) => balanceRegion(page).getByRole('paragraph');
const chart = (page: Page) => page.getByRole('region', {name: 'Left over each month'});
const months = (page: Page) => chart(page).locator('li[data-state]');
const states = (page: Page) =>
  months(page).evaluateAll((all) => all.map((item) => item.getAttribute('data-state')));
const reading = (page: Page) => chart(page).getByText(/^\w+ \d{4}( · so far)?Left over/);
const moneyFlow = (page: Page) => page.getByRole('region', {name: /^Where your money went/});
const cameIn = (page: Page) =>
  moneyFlow(page).getByRole('list', {name: 'Came in'}).getByRole('listitem');
const wentOut = (page: Page) =>
  moneyFlow(page).getByRole('list', {name: 'Went out'}).getByRole('listitem');
const balanceDays = (page: Page) =>
  balanceRegion(page).getByRole('table', {name: 'Balance at the end of each month'});

type BankData = (data: TestBankDataRequest) => Promise<unknown>;

async function open(
  page: Page,
  bankData: BankData,
  address = '',
  options: CashFlowOptions & {balance?: string; startsOn?: string} = {},
) {
  await bankData(cashFlowBankData(options));
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto(`/trends?tab=cash${address}`);
}

test('a running month shows what it spent so far, and the chart reads each month on hover, focus and in its table', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await open(page, bankData);

  await expect(spentFigure(page)).toHaveText('Spent so far, to 5 Nov€1,200About the same as usual');
  await expect(balance(page)).toHaveText(['Balance', '€24,300', '+€9,300 since 31 Oct 2025']);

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
});

test('the money flow shows the last complete month while one is running, and pointing at a node brings out its band', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await open(page, bankData);

  const flow = moneyFlow(page);
  await expect(flow.getByRole('heading')).toHaveText('Where your money went · October 2026');
  await expect(flow).toContainText('November appears once it ends');
  await expect(flow).toContainText('€3,000 came in, €2,000 went out');
  await expect(cameIn(page)).toHaveText(['Example Employer€3,000']);
  await expect(wentOut(page)).toHaveText([
    'Housing and utilities€1,200 · 40%',
    'Groceries€500 · 17%',
    'Shopping€200 · 7%',
    'Transportation€60 · 2%',
    'Entertainment€30 · 1%',
    'Health and fitness€10 · <1%',
    'Left over€1,000 · 33%',
  ]);

  const band = (node: string) =>
    flow.getByTestId('money-flow-band').and(flow.locator(`[data-node="${node}"]`));
  const strength = (node: string) =>
    band(node).evaluate((path) => Number(path.getAttribute('fill-opacity')));
  const atRest = await strength('GROCERIES');
  const groceries = flow.getByRole('link', {name: /^Groceries/});
  await groceries.focus();
  await expect.poll(() => strength('GROCERIES')).toBeGreaterThan(atRest);
  expect(await strength('SHOPPING')).toBeLessThan(atRest);
  await flow.getByText('Left over').hover();
  await expect.poll(() => strength('left-over')).toBeGreaterThan(atRest);
  expect(await strength('GROCERIES')).toBeLessThan(atRest);
  await expect(band('GROCERIES')).toHaveCSS('cursor', 'crosshair');
});

test('the money flow’s nodes open that month’s category and the transactions from that merchant', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await open(page, bankData);

  const flow = moneyFlow(page);
  const groceries = flow.getByRole('link', {name: /^Groceries/});
  await groceries.click();
  await expect(page).toHaveURL('/trends/categories/GROCERIES?period=2026-10&tab=cash');
  await page.goBack();
  await flow.getByRole('link', {name: /^Example Employer/}).click();
  await expect(page).toHaveURL(/\/transactions\?/);
  const search = new URL(page.url()).searchParams;
  expect(search.get('merchantGroup')).toMatch(/^k_/);
  expect(JSON.parse(search.get('cashFlows')!)).toEqual(['INCOME']);
  expect(search.get('date')).toMatch(/2026-10-01.*2026-10-31|2026-09-30T22.*2026-10-30T23/);
  await expect(transactionList(page).rows).toHaveCount(1);
  await expect(transactionList(page).rows).toContainText('Example Employer');
});

test('a month opened from the chart becomes the period, compared as chosen, and a year adds up its months', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await open(page, bankData);

  await chart(page)
    .getByRole('link', {name: /^March 2026/})
    .click();
  await expect(page).toHaveURL('/trends?tab=cash&period=2026-03-01');
  await expect(leftOverFigure(page)).toHaveText('Left over−€500€1,500 less than usual');
  await expect(balance(page)).toHaveText([
    'Balance on 31 Mar 2026',
    '€18,500',
    '+€14,500 since 31 Mar 2025',
  ]);
  await expect(months(page).last()).toContainText('Mar');
  await expect(moneyFlow(page).getByRole('heading')).toHaveText(
    'Where your money went · March 2026',
  );
  await expect(cameIn(page)).toHaveText(['Example Employer€3,000', 'From your balance€500']);
  await expect(moneyFlow(page)).not.toContainText('appears once it ends');

  await pickComparison(page, 'Same month last year');
  await expect(page).toHaveURL('/trends?tab=cash&period=2026-03-01&compare=lastYear');
  await expect(leftOverFigure(page)).toContainText('€1,500 less than March 2025');

  await choosePeriod(page, 'Year');
  await expect(page).toHaveURL('/trends?tab=cash&period=2026-01-01&compare=lastYear&interval=year');
  await expect(spentFigure(page)).toContainText('Spent so far, to 5 Nov');
  await expect(moneyFlow(page).getByRole('heading')).toHaveText('Where your money went · 2025');
  await expect(moneyFlow(page)).toContainText('2026 appears once it ends');
  await expect(months(page).last()).toContainText('Nov');
  await page.getByRole('button', {name: 'Previous year'}).click();
  await expect(leftOverFigure(page)).toHaveText(
    'Left over+€16,000Not enough history to compare with usual',
  );
  await expect(months(page).last()).toContainText('Dec');
  await moneyFlow(page)
    .getByRole('link', {name: /^Groceries/})
    .click();
  await expect(page).toHaveURL(
    '/trends/categories/GROCERIES?period=2025&compare=lastYear&tab=cash',
  );
  await page.getByRole('radio', {name: '6 months'}).click();
  await expect(page).toHaveURL('/trends/categories/GROCERIES?period=6m&compare=lastYear&tab=cash');
  await page.goBack();
  await page.getByRole('main').getByRole('link', {name: 'Trends', exact: true}).click();
  await expect(page).toHaveURL('/trends?tab=cash&interval=year&period=2025-01-01&compare=lastYear');
});

test('an owner whose month starts on another day opens the calendar month and year, and steps and goes back through them', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await startMonthOn(page, 25);
  await open(page, bankData);
  const unknown = page.getByRole('region', {name: 'No cash flow for this choice yet'});
  await unknown.getByRole('link', {name: 'Show November 2026 for all accounts'}).click();
  await expect(shownPeriod(page, 'November 2026')).toBeVisible();
  await expect(spentFigure(page)).toContainText('Spent so far, to 5 Nov');
  await expect(unknown).toHaveCount(0);

  await page.getByRole('button', {name: 'Previous month'}).click();
  await expect(page).toHaveURL('/trends?tab=cash&period=2026-10-01');
  await expect(leftOverFigure(page)).toContainText('+€1,000');
  await chart(page)
    .getByRole('link', {name: /^March 2026/})
    .click();
  await expect(leftOverFigure(page)).toContainText('−€500');
  await choosePeriod(page, 'Year');
  await expect(shownPeriod(page, '2026')).toBeVisible();
  await expect(page).toHaveURL('/trends?tab=cash&period=2026-01-01&interval=year');
  await expect(spentFigure(page)).toContainText('Spent so far, to 5 Nov');

  await page.goto('/trends?tab=cash&interval=year&period=2025-01-25');
  await unknown.getByRole('link', {name: 'Show 2025 for all accounts'}).click();
  await expect(leftOverFigure(page)).toContainText('+€16,000');

  await page.goto('/trends/categories/GROCERIES?period=2026-10&tab=cash');
  await page.getByRole('main').getByRole('link', {name: 'Trends', exact: true}).click();
  await expect(page).toHaveURL('/trends?tab=cash&period=2026-10-01');
  await expect(leftOverFigure(page)).toContainText('+€1,000');
});

test('with another month start day, the calendar month or year stays the same from tab to tab, and steps to the next one', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await startMonthOn(page, 25);
  await open(page, bankData, '&interval=year&period=2026-01-01');
  await showTab(page, 'Spending').click();
  await expect(shownPeriod(page, '1 Jan – 31 Dec')).toBeVisible();
  await showTab(page, 'Cash flow').click();
  await expect(shownPeriod(page, '2026')).toBeVisible();

  await page.goto('/trends?tab=cash&period=2026-11-01');
  await showTab(page, 'Spending').click();
  await expect(shownPeriod(page, '1 – 30 Nov')).toBeVisible();

  await page.goto('/trends?interval=custom&period=2026-03-01&to=2026-03-31');
  await showTab(page, 'Cash flow').click();
  await expect(shownPeriod(page, 'March 2026')).toBeVisible();
  await page.getByRole('button', {name: 'Next month'}).click();
  await expect(shownPeriod(page, 'April 2026')).toBeVisible();
  await expect(page).toHaveURL('/trends?period=2026-04-01&tab=cash');
});

test('a new owner sees empty slots before the data starts, no usual and no balance change', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await open(page, bankData, '', {
    firstMonth: '2026-09',
    startsOn: '2026-09-02',
    balance: '800.00',
  });
  await expect(months(page)).toHaveCount(12);
  expect(await states(page)).toEqual([
    ...Array<string>(9).fill('empty'),
    'part',
    'whole',
    'running',
  ]);
  await expect(chart(page).getByRole('link')).toHaveCount(3);
  await expect(chart(page).getByRole('link', {name: /^September 2026/})).toHaveAccessibleName(
    'September 2026, so far: +€1,000 left over, €3,000 in, €2,000 out',
  );
  const october = await boxOf(months(page).nth(10).getByTestId('left-over-bar'));
  const running = await boxOf(months(page).last().getByTestId('left-over-bar'));
  const label = await boxOf(months(page).last().getByText('Nov'));
  expect(running.y).toBeGreaterThanOrEqual(october.y + october.height - 1);
  expect(running.y + running.height).toBeLessThanOrEqual(label.y);
  await expect(chart(page).getByTestId('usual-line')).toHaveCount(0);
  await expect(balance(page)).toHaveText(['Balance', '€800', '']);
  await expect(moneyFlow(page).getByRole('heading')).toHaveText(
    'Where your money went · October 2026',
  );
});

test('a month or year the data covers in part gives its place to the last complete one, or to why none shows', async ({
  page,
  bankData,
}) => {
  const rows = cashFlowRows({firstMonth: '2026-07'});
  await bankData({
    syncedAt: '2026-11-05T11:00:00.000Z',
    accounts: [
      {
        transactionsFetchedThrough: '2026-08-31',
        transactions: startingOn(
          '2026-07-02',
          rows.filter(({bookingDate}) => bookingDate! < '2026-09-01'),
        ),
      },
      {
        transactionsFetchedThrough: '2026-11-05',
        transactions: startingOn('2026-09-02', rows),
      },
    ],
  });
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/trends?tab=cash&period=2026-09-01');
  await expect(moneyFlow(page).getByRole('heading')).toHaveText(
    'Where your money went · August 2026',
  );
  await expect(moneyFlow(page)).toContainText('Your data covers only part of September 2026');
  await expect(wentOut(page).first()).toContainText('Housing and utilities');

  await page.goto('/trends?tab=cash&period=2026-07-01');
  await expect(moneyFlow(page).getByRole('heading')).toHaveText('Where your money went');
  await expect(moneyFlow(page)).toContainText('Your data covers only part of July 2026.');
  await expect(wentOut(page)).toHaveCount(0);

  await page.goto('/trends?tab=cash&interval=year&period=2026-01-01');
  await expect(moneyFlow(page)).toContainText('2026 appears once it ends');
  await expect(wentOut(page)).toHaveCount(0);
});

test('with only a running month there is no money flow yet, and the page says when there will be', async ({
  page,
  bankData,
}) => {
  await open(page, bankData, '', {firstMonth: '2026-11'});
  await expect(moneyFlow(page).getByRole('heading')).toHaveText('Where your money went');
  await expect(moneyFlow(page)).toContainText('November appears once it ends');
  await expect(wentOut(page)).toHaveCount(0);
});

for (const {august, line} of [
  {august: '2026-08-02', line: 0},
  {august: '2026-08-01', line: 1},
])
  test(`the usual line ${line ? 'shows from' : 'waits for'} three complete months, with ${line ? 'three' : 'two and a part'}`, async ({
    page,
    bankData,
  }) => {
    await open(page, bankData, '', {firstMonth: '2026-08', startsOn: august});
    await expect(months(page).last()).toHaveAttribute('data-state', 'running');
    await expect(chart(page).getByTestId('usual-line')).toHaveCount(line);
    await expect(chart(page).getByText('In a usual month, +€1,000 is left over.')).toHaveCount(
      line,
    );
  });

test('a period before the cash flow history says how far it goes back', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: '2026-11-05T11:00:00.000Z',
    accounts: [
      {
        transactionsFetchedThrough: '2026-11-05',
        transactions: [
          paid('2006-01-10', '-20.00', 'Example Market', 'GROCERIES'),
          paid('2026-11-02', '-20.00', 'Example Market', 'GROCERIES'),
        ],
      },
    ],
  });
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/trends?tab=cash&period=2006-12-01');
  await expect(page.getByRole('main')).toContainText(
    'No cash flow for December 2006Cash flow starts in 2007.',
  );
  await expect(leftOverFigure(page)).toHaveCount(0);
});

test('when the banks can’t be read, Cash flow and Spending still show', async ({
  page,
  bankData,
}) => {
  await bankData(cashFlowBankData());
  await page.clock.setFixedTime(HOME_NOW);
  await rateLimited(page, '**/bank-connections', {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: (request) => request.resourceType() !== 'document',
  });
  await page.goto('/trends?tab=cash&period=2026-03-01');
  await expect(leftOverFigure(page)).toContainText('−€500');
  await showTab(page, 'Spending').click();
  await expect(spentFigure(page)).toContainText('€3,500');
  await expect(page.getByRole('region', {name: 'By category'})).toContainText('Groceries');
});

test('one extreme month is cut at its end, so the other months stay readable', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await open(page, bankData, '', {
    income: (month): Record<string, number> =>
      month === '2026-11' ? {} : {'Example Employer': month === '2026-07' ? 200_000 : 3000},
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
  expect((await boxOf(chart(page).getByTestId('usual-line'))).y).toBeCloseTo(tall.y, 0);
  await expect(
    chart(page).getByRole('link', {
      name: 'July 2026: +€198,000 left over, €200,000 in, €2,000 out',
    }),
  ).toBeVisible();
});

test('when the data stops, later months are empty, the last whole month is drawn and the balance is dated', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await bankData({
    ...cashFlowBankData({
      through: '2026-09-20',
      spending: (month) => (month > '2026-09' ? {} : {...USUAL_SPENDING}),
      income: (month): Record<string, number> =>
        month >= '2026-09' ? {} : {'Example Employer': 3000},
    }),
    status: 'EXPIRED',
    syncStatus: 'EXPIRED',
  });
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/trends?tab=cash');
  await expect(page.getByRole('region', {name: 'No data for November 2026 yet'})).toContainText(
    'Your data ends on 20 September 2026.',
  );
  await expect(balance(page).first()).toHaveText('Balance on 20 Sep 2026');
  await expect(balance(page).last()).toContainText('since 31 Aug 2025');
  await expect(balanceDays(page).getByRole('row').last()).toContainText('20 Sep 2026');
  expect((await states(page)).slice(-4)).toEqual(['whole', 'part', 'empty', 'empty']);
  await expect(moneyFlow(page).getByRole('heading')).toHaveText(
    'Where your money went · August 2026',
  );
});

test('when the accounts cover up to different days, the balance is the one on the day they all cover and its change runs from the month end a year before', async ({
  page,
  bankData,
}) => {
  await bankData(cashFlowBankData());
  await bankData({
    bankName: 'Example Savings Bank',
    syncedAt: '2026-10-02T11:00:00.000Z',
    accounts: [
      {
        balance: '1000.00',
        transactionsFetchedThrough: '2026-10-02',
        transactions: [paid('2025-01-10', '1000.00', 'Example Employer', 'INCOME')],
      },
    ],
  });
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/trends?tab=cash');
  await expect(balance(page)).toHaveText([
    'Balance on 2 Oct 2026',
    '€24,300',
    '+€9,300 since 30 Sep 2025',
  ]);
});

test('beside an account imported long ago, the balance is dated by that one and its change names the 12 months to today', async ({
  page,
  bankData,
}) => {
  await bankData(cashFlowBankData());
  await bankData({
    statementFiles: true,
    syncedAt: '2026-04-12T00:00:00.000Z',
    accounts: [{balance: '0.00', importedAt: '2026-04-12T10:00:00.000Z'}],
  });
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/trends?tab=cash');
  await expect(balance(page)).toHaveText([
    'Balance on 12 Apr 2026',
    '€24,300',
    '+€9,300 from 31 Oct 2025 to 5 Nov 2026',
  ]);
  await expect(balanceDays(page).getByRole('row').last()).toContainText('€24,300');
});

test('an account that held money before its history starts leaves no change over the year, and the line starts with it', async ({
  page,
  bankData,
}) => {
  const data = cashFlowBankData({balance: '23300.00'});
  data.accounts.push({
    balance: '1000.00',
    transactionsFetchedThrough: '2026-11-05',
    transactions: [paid('2026-08-10', '-10.00', 'Example Kiosk', 'GROCERIES')],
  });
  await bankData(data);
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/trends?tab=cash');
  await expect(balance(page)).toHaveText(['Balance', '€24,300', '']);
  await expect(balanceDays(page).getByRole('rowheader')).toHaveText([
    '31 Aug 2026',
    '30 Sep 2026',
    '31 Oct 2026',
    '5 Nov 2026',
  ]);
});

test('hidden accounts count in no balance, and a month none is known for shows none', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: '2026-11-05T11:00:00.000Z',
    accounts: [
      {transactionsFetchedThrough: '2026-11-05', transactions: cashFlowRows()},
      {
        balance: '24300.00',
        transactionsFetchedThrough: '2026-11-05',
        transactions: [paid('2026-01-10', '-10.00', 'Example Kiosk', 'GROCERIES')],
      },
      {
        balance: '99999.00',
        hidden: true,
        transactionsFetchedThrough: '2026-11-05',
        transactions: [paid('2024-12-05', '-10.00', 'Example Kiosk', 'GROCERIES')],
      },
    ],
  });
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/trends?tab=cash');
  await expect(balance(page).nth(1)).toHaveText('€24,300');
  await page.goto('/trends?tab=cash&interval=year&period=2025-01-01');
  await expect(balance(page)).toHaveText(['Balance on 31 Dec 2025', '—', '']);
});

test.describe('on a touch screen', () => {
  test.use({hasTouch: true});

  test('a wide chart’s first tap reads a month out and the second opens it', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1024, height: 1000});
    await open(page, bankData);
    const july = chart(page).getByRole('link', {name: /^July 2026/});
    await july.tap();
    await expect(reading(page)).toContainText('July 2026');
    await expect(page).toHaveURL('/trends?tab=cash');
    await july.tap();
    await expect(page).toHaveURL('/trends?tab=cash&period=2026-07-01');
  });

  test('on a phone a tap or an arrow key reads a month out, and both sides of the money flow open their lists', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await open(page, bankData);
    const slider = chart(page).getByRole('slider', {name: 'Left over per month'});
    await expect(slider).toHaveAttribute(
      'aria-valuetext',
      'November 2026, so far: −€1,200 left over, €0 in, €1,200 out',
    );
    await expect(slider).toHaveCSS('cursor', 'crosshair');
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
    await expect(page).toHaveURL('/trends/categories/GROCERIES?period=2026-10&tab=cash');
  });
});

for (const width of [1440, 390])
  test(`at ${width}px nothing moves while the next visit to Cash flow loads`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await open(page, bankData, '&period=2026-03-01');
    await expect(wentOut(page)).toHaveCount(6);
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

    const release = await holdRequests(
      page,
      /\/bank-transactions\/(period-spending|cash-flow|balance-trend|breakdown)\?/,
    );
    try {
      await page.reload();
      await expect(leftOverFigure(page)).toHaveAttribute('aria-busy', 'true');
      await expect(moneyFlow(page).locator('[aria-busy="true"]')).toBeVisible();
      expect(await places()).toEqual(loaded);
    } finally {
      release();
    }
    await expect(wentOut(page)).toHaveCount(6);
    expect(await places()).toEqual(loaded);
  });

for (const {part, path, says, other} of [
  {
    part: 'the history',
    path: 'cash-flow',
    says: ["Couldn't load your cash flow", "Couldn't load where your money went"],
    other: balanceRegion,
  },
  {part: 'the balance', path: 'balance-trend', says: ["Couldn't load your balance"], other: chart},
  {
    part: 'the money flow',
    path: 'breakdown',
    says: ["Couldn't load where your money went"],
    other: chart,
  },
])
  test(`when ${part} cannot load, the rest stays and Try again fills it in`, async ({
    page,
    bankData,
  }) => {
    await bankData(cashFlowBankData());
    await page.clock.setFixedTime(HOME_NOW);
    let failing = true;
    await rateLimited(page, `**/bank-transactions/${path}?**`, {
      body: {statusCode: 429, message: 'Too Many Requests'},
      when: () => failing,
    });
    await page.goto('/trends?tab=cash&period=2026-03-01');
    const alerts = page.getByRole('alert');
    await expect(alerts).toHaveText(says.map((text) => new RegExp(`^${text}`)));
    for (const text of says) expect(await countAfterToasts(page, page.getByText(text))).toBe(1);
    await expect(other(page).locator('[aria-busy="true"]')).toHaveCount(0);
    failing = false;
    await alerts.last().getByRole('button', {name: 'Try again'}).click();
    await expect(alerts).toHaveCount(0);
    await expect(leftOverFigure(page)).toContainText('−€500');
    await expect(balance(page).nth(1)).toHaveText('€18,500');
    await expect(wentOut(page)).toHaveCount(6);
  });

const readsDecemberBalance = (request: Request) =>
  request.url().includes('/bank-transactions/balance-trend?') &&
  new URL(request.url()).searchParams.get('asOf') === '2026-12-01';

test('past midnight into a new month, no figure of the month before stands under the new one', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 1000});
  await bankData(cashFlowBankData());
  await page.clock.install({time: HOME_NOW});
  await page.clock.setSystemTime(new Date('2026-11-30T23:59:30+01:00'));
  await page.goto('/trends?tab=cash');
  await expect(balance(page).nth(1)).toHaveText('€24,300');
  const balanceSection = balanceRegion(page);

  const release = await holdRequests(page, '**/bank-transactions/balance-trend?**', {
    when: readsDecemberBalance,
  });
  try {
    await skipClock(page, 60_000);
    await expect.poll(() => release.held.length).toBe(1);
    await expect(shownPeriod(page, 'December 2026')).toBeVisible();
    await expect(balanceSection).toHaveAttribute('aria-busy', 'true');
    await expect(balance(page).nth(1)).not.toContainText('€');
  } finally {
    release();
  }
  await expect(balanceSection).not.toHaveAttribute('aria-busy');
});
