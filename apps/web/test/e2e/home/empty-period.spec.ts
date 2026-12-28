import {HOME_NOW, paid} from '../../data/home-bank-data.data';
import {API_URL, APP_ORIGIN_HEADERS, expect, home, test, transactionList} from '../../fixtures';
import {rateLimited} from '../../utils/api-mocks';
import {boxOf, expectLoaded} from '../../utils/layout';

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

for (const width of [390, 1440])
  test(`at ${width}px, a period before, between and after the data says so once, leads to one with data, and moves nothing above the chart`, async ({
    page,
    bankData,
  }) => {
    await bankData(withGap());
    await page.clock.setFixedTime(HOME_NOW);
    await page.setViewportSize({width, height: 900});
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
  await expect(main.getByText('No matches')).toBeVisible();
  await choose('2026-11-01', '2026-11-04');
  await expect(main.getByText('No data yet', {exact: true})).toBeVisible();
  await expect(
    page
      .getByRole('status')
      .filter({hasText: /^No data yet\. Your data ends on 28 October 2026\.$/}),
  ).toHaveCount(1);
  await expect(main.getByText('Your data ends on 28 October 2026.')).toBeVisible();
  await choose('2026-01-01', '2026-01-31');
  await expect(main.getByText('No data this far back')).toBeVisible();
  await choose('2026-08-01', '2026-08-31');
  await expect(main.getByText('These days are missing')).toBeVisible();
  await main.getByRole('button', {name: 'Show October 2026'}).click();
  await expect(transactionList(page).rows).toHaveCount(2);
  await choose('2026-08-01', '2026-08-31');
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
  await expect(main.getByText('No matches', {exact: true})).toBeVisible();
  await page.goto(`/transactions?${dates('2026-10-30', '2026-11-02')}`);
  await expect(main.getByText('Your data ends on 28 October 2026.')).toBeVisible();
  await page.goto(`/transactions?search=nothing&${dates('2026-10-30', '2026-11-02')}`);
  await expect(main.getByText('No matches', {exact: true})).toBeVisible();

  const hidden = await page.request.patch(
    `${API_URL}/bank-connections/${connectionId}/accounts/${bankAccounts[1].id}`,
    {headers: APP_ORIGIN_HEADERS, data: {isHidden: true}},
  );
  expect(hidden.status()).toBe(200);
  await page.goto(`/transactions?${dates('2026-10-30', '2026-11-02')}`);
  await expect(main.getByText('No matches', {exact: true})).toBeVisible();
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
    await bankData(withGap());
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

    await page.goto('/trends/categories/GROCERIES?period=2026-08-01');
    await expect(main.getByText('These days are missing')).toBeVisible();
    await expect(room).toHaveCount(0);
  });
