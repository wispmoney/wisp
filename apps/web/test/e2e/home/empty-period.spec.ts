import {HOME_NOW, paid} from '../../data/home-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  expect,
  home,
  test,
  transactionList,
} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {boxOf, expectLoaded, setTextSize} from '../../utils/layout';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';
import {spent} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const withGap = () => ({
  syncedAt: '2026-10-28T11:00:00.000Z',
  accounts: [
    {
      transactionsFetchedThrough: '2026-06-30',
      transactions: [
        paid('2026-04-01', '-900.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
        paid('2026-06-02', '-40.00', 'Example Market', 'GROCERIES'),
      ],
    },
    {
      transactionsFetchedThrough: '2026-10-28',
      transactions: [
        paid('2026-10-02', '-900.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
        paid('2026-10-05', '-40.00', 'Example Market', 'GROCERIES'),
      ],
    },
  ],
});

for (const {width, textSize} of [
  {width: 320, textSize: '150%'},
  {width: 390, textSize: '100%'},
  {width: 390, textSize: '150%'},
  {width: 1440, textSize: '100%'},
])
  test(`at ${width}px with text at ${textSize}, a period before, between and after the data says so once, leads to one with data, and moves nothing above the chart`, async ({
    page,
    bankData,
  }) => {
    await bankData(withGap());
    await page.clock.setFixedTime(HOME_NOW);
    await page.setViewportSize({width, height: 900});
    await setTextSize(page, textSize);
    const main = page.getByRole('main');
    const {spending, latest, figure, nextPeriod, periodButton, previousPeriod, section} =
      home(page);
    const room = spending.getByTestId('chart-room');
    const chartTop = async () => (await boxOf(room)).y;
    const step = (name: string) => spending.getByRole('link', {name, exact: true});

    await page.goto('/?period=2026-10-01');
    await expect(figure).toHaveText('€940.00');
    await expectLoaded(main);
    const chart = await boxOf(room);
    await nextPeriod.click();
    await expect(spending).toContainText('No data yetYour data ends on 28 October 2026.');
    await expect(section('By category')).toHaveCount(0);
    await expect(latest).toHaveCount(0);
    await expect(spending.getByRole('link', {name: /Income|Left over/})).toHaveCount(0);
    await expect.poll(chartTop).toBeCloseTo(chart.y, 0);
    expect((await boxOf(room)).height).toBeCloseTo(chart.height, 0);
    await step('Show October 2026').click();
    await expect(figure).toHaveText('€940.00');
    await expect.poll(chartTop).toBeCloseTo(chart.y, 0);
    await expect(section('By category')).toBeVisible();

    await page.goto('/?period=2026-06-01');
    await expect(figure).toHaveText('€40.00');
    await expectLoaded(main);
    const beforeGap = await chartTop();
    await nextPeriod.click();
    await expect(spending).toContainText('These days are missing');
    await expect.poll(chartTop).toBeCloseTo(beforeGap, 0);

    await page.goto('/?period=2026-08-01');
    await expect(spending).toContainText(
      'These days are missingYour bank or files gave Wisp no data for them.',
    );
    await expect(previousPeriod).toBeEnabled();

    await page.goto('/?period=2025-06-01');
    await expect(spending).toContainText('No data this far backYour data starts on 1 April 2026.');
    await expect(previousPeriod).toBeDisabled();
    await step('Show April 2026').click();
    await expect(periodButton).toHaveAccessibleName(/^Period, Apr(il)? 2026$/);
  });

test('Transactions says when the chosen dates have no data, and leads to dates that do', async ({
  page,
  bankData,
}) => {
  await bankData(withGap());
  await page.clock.setFixedTime(HOME_NOW);
  const main = page.getByRole('main');
  const choose = (from: string, to: string) =>
    page.goto(`/transactions?date=${encodeURIComponent(JSON.stringify({from, to}))}`);
  await choose('2026-05-05', '2026-05-20');
  await expect(transactionList(page).noMatches).toContainText(
    'No transactions match these filters',
  );
  await choose('2026-11-01', '2026-11-04');
  await expect(main.getByText('No data yet', {exact: true})).toBeVisible();
  await expect(main.getByText('Your data ends on 28 October 2026.')).toBeVisible();
  await choose('2026-01-01', '2026-01-31');
  await expect(main.getByText('No data this far back')).toBeVisible();
  await choose('2026-08-01', '2026-08-31');
  await expect(main.getByText('These days are missing')).toBeVisible();
  await main.getByRole('button', {name: 'Show October 2026'}).click();
  await expect(transactionList(page).rows).toHaveCount(2);
  await page.goBack();
  await expect(
    main.getByRole('status').filter({
      hasText: /^These days are missing\. Your bank or files gave Wisp no data for them\.$/,
    }),
  ).toHaveCount(1);
  await main.getByRole('button', {name: 'Show all dates'}).click();
  await expect(transactionList(page).rows).toHaveCount(4);
});

test('days the bank covers before the first payment show a real zero', async ({page, bankData}) => {
  await bankData({
    accounts: [
      {
        syncCoveredFrom: '2026-08-01',
        syncCoveredThrough: '2026-10-28',
        transactions: [paid('2026-10-02', '-900.00', 'Example Housing', 'HOUSING_AND_UTILITIES')],
      },
    ],
  });
  await page.clock.setFixedTime(HOME_NOW);
  await page.goto('/?period=2026-09-01');
  await expect(home(page).figure).toHaveText('€0.00');
  await expect(page.getByRole('main').getByText('No data this far back')).toHaveCount(0);
});

test('Transactions says dates have no data only when none of the listed accounts has any', async ({
  page,
  bankData,
}) => {
  const paidOn = (date: string) => [paid(date, '-40.00', 'Example Market', 'GROCERIES')];
  const {connectionId, bankAccounts} = await bankData({
    accounts: [
      {transactionsFetchedThrough: '2026-10-10', transactions: paidOn('2026-10-02')},
      {transactionsFetchedThrough: '2026-10-28', transactions: paidOn('2026-10-12')},
    ],
  });
  await page.clock.setFixedTime(HOME_NOW);
  const main = page.getByRole('main');
  const dates = (from: string, to: string) =>
    `date=${encodeURIComponent(JSON.stringify({from, to}))}`;
  await page.goto(`/transactions?${dates('2026-10-14', '2026-10-15')}`);
  await expect(transactionList(page).noMatches).toContainText(
    'No transactions match these filters',
  );
  await page.goto(`/transactions?${dates('2026-10-30', '2026-11-02')}`);
  await expect(main.getByText('Your data ends on 28 October 2026.')).toBeVisible();
  await page.goto(`/transactions?search=nothing&${dates('2026-10-30', '2026-11-02')}`);
  await expect(transactionList(page).noMatches).toContainText('No matches for "nothing"');

  const hidden = await page.request.patch(
    `${API_URL}/bank-connections/${connectionId}/accounts/${bankAccounts[1].id}`,
    {headers: APP_ORIGIN_HEADERS, data: {isHidden: true}},
  );
  expect(hidden.status()).toBe(200);
  await page.goto(`/transactions?${dates('2026-10-30', '2026-11-02')}`);
  await expect(transactionList(page).noMatches).toContainText(
    'No transactions match these filters',
  );
});

test('in a period without data, a failed answer is said and tried again', async ({
  page,
  bankData,
}) => {
  await bankData(withGap());
  await page.clock.setFixedTime(HOME_NOW);
  const main = page.getByRole('main');
  const {spending, latest, figure, nextPeriod} = home(page);
  const again = main.getByRole('button', {name: 'Try again'});
  await page.goto('/?period=2026-10-01');
  await expect(figure).toHaveText('€940.00');
  await expectLoaded(main);

  let failing = 'spending-pace';
  await rateLimited(page, /\/bank-transactions(\/spending-pace)?\?/, {
    when: (request) => new URL(request.url()).pathname.endsWith(failing),
  });
  await nextPeriod.click();
  await expect(spending).toContainText("Couldn't load your spending");
  await expect(spending.getByText('No data yet')).toHaveCount(0);

  failing = '/bank-transactions';
  await page.goto('/?period=2026-11-01');
  await expect(spending).toContainText('No data yet');
  await expect(main.getByText("Couldn't load your latest transactions")).toBeVisible();
  failing = 'nothing';
  await again.click();
  await expect(main.getByText("Couldn't load your latest transactions")).toHaveCount(0);
  await expect(latest).toHaveCount(0);
});

for (const width of [390, 1440])
  test(`at ${width}px, a category’s chart keeps its place in a year without data, and a month without data has no chart`, async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [
        {
          transactionsFetchedThrough: '2026-10-28',
          transactions: [
            paid('2026-04-01', '-900.00', 'Example Housing', 'HOUSING_AND_UTILITIES'),
            paid('2026-10-05', '-80.00', 'Example Market', 'GROCERIES'),
          ],
        },
      ],
    });
    await page.clock.setFixedTime(HOME_NOW);
    await page.setViewportSize({width, height: 900});
    const main = page.getByRole('main');
    const room = main.getByTestId('chart-room');
    await page.goto('/trends/categories/GROCERIES?interval=year&period=2026-01-01');
    await expect(main.getByText('€80.00').first()).toBeVisible();
    await expectLoaded(main);
    const chart = await boxOf(room);

    await page.goto('/trends/categories/GROCERIES?interval=year&period=2025-01-01');
    await expect(main.getByText('No data this far back')).toBeVisible();
    const kept = await boxOf(room);
    expect(kept.y).toBeCloseTo(chart.y, 0);
    expect(kept.height).toBeCloseTo(chart.height, 0);

    await page.goto('/trends/categories/GROCERIES?period=2026-11-01');
    await expect(main.getByText('No data yet')).toBeVisible();
    await expect(room).toHaveCount(0);
  });

test('while all accounts are hidden, each page of figures has only its title and that message, which leads to Accounts, which shows that message right above the hidden accounts, without a total or chart', async ({
  page,
  bankData,
}) => {
  const {connectionId, bankAccounts} = await bankData({
    accounts: [
      {
        name: 'Example Account',
        balance: '100.00',
        transactions: [paid('2026-10-12', '-40.00', 'Example Market', 'GROCERIES')],
      },
    ],
  });
  const hidden = await page.request.patch(
    `${API_URL}/bank-connections/${connectionId}/accounts/${bankAccounts[0].id}`,
    {headers: APP_ORIGIN_HEADERS, data: {isHidden: true}},
  );
  expect(hidden.status()).toBe(200);
  await page.clock.setFixedTime(HOME_NOW);
  const main = page.getByRole('main');
  for (const path of ['/', '/trends', '/trends?view=income', '/upcoming']) {
    await page.goto(path);
    await expect(main.getByText('All your accounts are hidden', {exact: true})).toHaveCount(1);
    await expect(main.getByText('Show one to see its figures here.')).toBeVisible();
    await expect(main.getByText(/transactions arrive/)).toHaveCount(0);
    await expect(main.getByRole('heading', {level: 1})).toBeVisible();
    await expect(main.getByTestId('chart-room')).toHaveCount(0);
    await expect(main.getByText('Total balance').filter({visible: true})).toHaveCount(0);
    await expect(main.getByRole('tab')).toHaveCount(0);
    await expect(main.getByRole('button', {name: /2026/})).toHaveCount(0);
  }
  await main.getByRole('link', {name: 'Open Accounts'}).click();
  const {total, balanceRange, hiddenAccounts, hiddenList} = accountsPage(page);
  const detail = main.getByText('Show one to see its balance here.');
  await expect(main.getByText('All your accounts are hidden', {exact: true})).toBeVisible();
  await expect(total).toHaveCount(0);
  await expect(balanceRange(main)).toHaveCount(0);
  const [said, below] = await Promise.all([boxOf(detail), boxOf(hiddenAccounts)]);
  expect(below.y - (said.y + said.height)).toBeLessThan(40);
  await expect(hiddenList.getByRole('button', {name: /^Example Account/})).toBeVisible();
  await hiddenAccounts.click();
  await expect(hiddenList).toBeHidden();
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/');
  await expect(main.getByRole('heading', {name: 'Home', level: 1})).toBeVisible();
  await expect(main.getByText('All your accounts are hidden', {exact: true})).toBeVisible();
  await expect(home(page).phoneBalance).toHaveCount(0);
});

test('a hidden account’s balance counts for none of the shown accounts, on Accounts and in Trends', async ({
  page,
  bankData,
}) => {
  const {connectionId, bankAccounts} = await bankData({
    statementFiles: true,
    accounts: [
      {
        name: 'Example Current',
        transactionsFetchedThrough: '2026-10-28',
        transactions: [paid('2026-10-12', '-40.00', 'Example Market', 'GROCERIES')],
      },
      {
        name: 'Example Savings',
        balance: '100.00',
        transactionsFetchedThrough: '2026-10-28',
        transactions: [paid('2026-10-05', '-12.00', 'Example Shop', 'SHOPPING')],
      },
    ],
  });
  await page.clock.setFixedTime(HOME_NOW);
  const main = page.getByRole('main');
  const balance = main.getByRole('region', {name: /^Balance/});
  const byAccount = page.getByRole('region', {name: 'By account'});
  const {total, balanceRange} = accountsPage(page);
  await page.goto('/accounts');
  await expect(balanceRange(total)).toBeVisible();
  await page.goto('/trends?view=balance&period=2026-10-01');
  await expect(byAccount).toContainText('Example Savings');

  const hidden = await page.request.patch(
    `${API_URL}/bank-connections/${connectionId}/accounts/${bankAccounts[1].id}`,
    {headers: APP_ORIGIN_HEADERS, data: {isHidden: true}},
  );
  expect(hidden.status()).toBe(200);
  await page.goto('/trends?view=balance&period=2026-10-01');
  await expect(balance).toContainText('No balance yet');
  await expect(balance.getByTestId('chart-room')).toHaveCount(0);
  await expect(byAccount).toHaveCount(0);
  await page.goto('/accounts');
  await expect(main.getByRole('button', {name: /Hidden accounts/})).toBeVisible();
  await expect(balanceRange(total)).toHaveCount(0);
});

test('a month one account has no data for shows what the others spent, on Home and in Trends alike, and names the missing days in place of a line', async ({
  page,
  bankData,
}) => {
  await bankData({
    syncedAt: '2026-10-28T11:00:00.000Z',
    accounts: [
      {
        name: 'Example Current',
        transactionsFetchedThrough: '2026-10-28',
        transactions: [
          paid('2026-08-05', '-12.00', 'Example Shop', 'SHOPPING'),
          paid('2026-09-05', '-40.00', 'Example Market', 'GROCERIES'),
          paid('2026-10-05', '-12.00', 'Example Shop', 'SHOPPING'),
        ],
      },
    ],
  });
  await importStatements(page.request, [
    statementFile(
      'before.xml',
      camt053({
        opening: '4000.00',
        closing: '3501.00',
        entries: [
          {amount: '1.00', day: '2026-07-01', info: 'Example Interest'},
          {amount: '-500.00', day: '2026-08-10', info: 'Example Housing'},
          {amount: '0.00', day: '2026-08-31', info: 'Example Notice'},
        ],
      }),
    ),
    statementFile(
      'after.xml',
      camt053({
        opening: '3400.00',
        closing: '3401.00',
        entries: [
          {amount: '0.50', day: '2026-10-01', info: 'Example Interest'},
          {amount: '0.50', day: '2026-10-28', info: 'Example Interest'},
        ],
      }),
    ),
  ]);
  await page.clock.setFixedTime(HOME_NOW);
  const main = page.getByRole('main');
  await page.goto('/?period=2026-09-01');
  const {spending, figure, delta, section} = home(page);
  await expect(figure).toHaveText('€40.00');
  await expect(delta).toContainText('has no data for 1 – 30 Sep');
  await expect(spending.getByText(/^No data for/)).toHaveCount(0);
  const noLine = 'A line needs at least two days without missing data.';
  await expect(spending.getByText(noLine, {exact: true})).toBeVisible();
  await expect(spending.getByTestId('chart-room')).toHaveCount(0);
  await expect(section('By category').getByRole('link', {name: /Groceries/})).toContainText(
    '€40.00',
  );
  await page.goto('/trends?period=2026-09-01');
  const report = main.getByRole('region', {name: 'Spent in September 2026'});
  await expect(report).toContainText('€40.00');
  await expect(report).toContainText('has no data for 1 – 30 Sep');
  await expectLoaded(main);
  await expect(report.getByText(noLine, {exact: true})).toBeVisible();
  await expect(report.getByTestId('chart-room')).toHaveCount(0);
  const {y} = await boxOf(spent(page).label);
  const release = await holdRequests(page, '**/bank-transactions/spending-pace?*');
  const next = main.getByRole('region', {name: 'Spent in October 2026'});
  try {
    await main.getByRole('button', {name: /^Next /}).click();
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    await expect(next).toBeVisible();
    await expect(next).not.toContainText('€40.00');
    expect((await boxOf(spent(page).label)).y).toBeCloseTo(y, 0);
  } finally {
    release();
  }
  await expect(next).toContainText('€12.00');
  await expect(next.getByRole('slider')).toBeVisible();
});
