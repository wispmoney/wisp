import type {BankConnection, RecurringSeries, StandsOut} from '@wisp/contracts';

import {HOME_USER_AUTH_FILE} from '../../constants/auth.constants';
import {createAccount} from '../../data/account.data';
import {
  GYM_KEY,
  HOME_CONNECTION,
  HOME_NOW,
  HOME_REVIEW_COUNTS,
  NO_STANDS_OUT,
  PHONE_KEY,
  homeHistory,
  homeRecurring,
  homeStandsOut,
  mockSyntheticHome,
} from '../../data/home-history.data';
import {API_URL, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {fulfillJson, mockJson} from '../../utils/api-mocks';
import {boxOf, expectLoaded, expectNoHorizontalOverflow} from '../../utils/layout';

test.describe('Home without banks', () => {
  // The empty Home and the first run from it: `first-run.spec.ts`.
  test('ignores connections that never finished authorizing', async ({
    page,
    homePage,
    freshAccount: _account,
  }) => {
    await mockSyntheticHome(page, {
      connections: [
        {
          ...HOME_CONNECTION,
          id: '00000000-0000-4000-8000-0000000000aa',
          status: 'PENDING_AUTHORIZATION',
          syncStatus: 'IDLE',
          bankAccounts: [],
        },
      ],
    });
    await page.goto('/');

    await expect(homePage.emptyStateTitle).toBeVisible();
  });
});

test.describe('Home', () => {
  test.use({storageState: HOME_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test.beforeEach(async ({page}) => {
    await page.clock.setFixedTime(new Date('2026-10-20T12:00:00.000Z'));
  });

  test('shows the month against the usual up to the last synced day, the dated balance, and what to categorize', async ({
    page,
    homePage,
  }) => {
    await page.goto('/');
    await expect(page.getByRole('heading', {level: 1})).toHaveText('Good afternoon, Alex');

    // The bank last synced on 14 October; the savings file runs to 2 October, so the total is as old as that.
    await expect(homePage.paceFigure).toHaveText('€1,119');
    // April to September, each added up to the 14th, average €1,094.05.
    await expect(homePage.paceNote).toHaveText('€25 more than usual by 14 Oct');
    await expect(homePage.balance).toContainText('Balance on 2 Oct');
    await expect(homePage.balanceFigure).toHaveText('€7,585');

    const needs = homePage.section('Needs you');
    await expect(needs).toContainText('2 uncategorized');
    await expectAccessible(page);
    await needs.getByRole('link', {name: 'Categorize'}).click();
    await expect(page).toHaveURL(/\/transactions\?uncategorized=true$/);
  });
});

test.describe('Home on reopen', () => {
  test.use({storageState: HOME_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test('reopening the app lands on Home with its saved figures while they refresh', async ({
    page,
    homePage,
  }) => {
    // A running clock: saving for offline use waits a second between saves.
    await page.clock.install({time: new Date('2026-10-20T12:00:00.000Z')});
    await page.goto('/');
    await expect(homePage.paceFigure).toHaveText('€1,119');
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem('wisp-offline-cache')?.includes('spending-pace')),
      )
      .toBe(true);
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Transactions'})
      .click();
    await expect(page).toHaveURL(/\/transactions/);
    await page.goto('about:blank');

    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    // The saved account decides nothing until Wisp confirms it; every other read waits.
    await page.route(`${API_URL}/**`, async (route) => {
      const {pathname} = new URL(route.request().url());
      if (['fetch', 'xhr'].includes(route.request().resourceType()) && pathname !== '/accounts/me')
        await held;
      await route.fallback();
    });
    try {
      await page.goto('/');
      await homePage.expectToBeOnPage();
      await expect(page.getByRole('heading', {level: 1})).toHaveText('Good afternoon, Alex');
      await expect(homePage.paceFigure).toHaveText('€1,119');
      await expect(homePage.balanceFigure).toHaveText('€7,585');
    } finally {
      release();
    }
  });
});

/** Today in the synthetic history is 5 November, so the 14 days ahead end on 19 November. */
function recurringLists(
  bills: Partial<RecurringSeries>[],
  income: Partial<RecurringSeries>[] = [],
) {
  const lists = homeRecurring();
  const [, , base] = lists.expenses.series;
  const fill =
    (direction: RecurringSeries['direction']) =>
    (one: Partial<RecurringSeries>, index: number) => ({
      ...base,
      key: `${direction}-${index}`,
      direction,
      thisMonth: {paid: [], due: []},
      nextMonth: {paid: [], due: []},
      ...one,
    });
  return {
    expenses: {...lists.expenses, series: bills.map(fill('EXPENSE'))},
    income: {...lists.income, series: income.map(fill('INCOME'))},
  };
}
const due = (...dates: string[]) => ({
  paid: [],
  due: dates.map((date) => ({date, amount: null, late: date < '2026-11-05'})),
});

const consentEndingIn = (id: string, days: number): BankConnection => ({
  ...HOME_CONNECTION,
  id,
  consentValidUntil: new Date(HOME_NOW.getTime() + days * 24 * 60 * 60 * 1000).toISOString(),
});

test.describe('Home sections', () => {
  test.use({
    storageState: {cookies: [], origins: []},
    timezoneId: 'Europe/Amsterdam',
    viewport: {width: 1440, height: 1000},
  });

  test('shows the month, what needs the owner, what stands out, what is coming up and the latest transactions, each leading to its page', async ({
    page,
    homePage,
  }) => {
    const history = homeHistory();
    const paceOf = history.paceOf;
    // €8 over is under half a percent of a usual month.
    history.paceOf = (asOf) => ({...paceOf(asOf), spending: '1208.00'});
    await mockSyntheticHome(page, {history});
    await mockJson(page, '**/bank-transactions/stands-out?**', homeStandsOut());
    await page.goto('/');

    await expect(homePage.paceFigure).toHaveText('€1,208');
    await expect(homePage.paceNote).toHaveText('About the same as usual by 5 Nov');
    await expect(homePage.balanceFigure).toHaveText('€24,300');
    await expect(homePage.balance).toHaveText(/^Balance€/);
    // The late energy bill of €35 and the phone bill on the 14th; the rent on 1 December is not in it.
    await expect(homePage.balanceNote).toHaveText('€50 due by 19 Nov');
    await expect(homePage.section('Needs you').getByRole('listitem')).toHaveText([
      '3 uncategorized transactionsChoose their categoriesCategorize',
    ]);
    const standsOut = homePage.section('Stands out this month');
    await expect(standsOut.getByRole('listitem')).toHaveText([
      'Shopping is €120 above usual€310 so far · usually €190 by 5 Nov',
      'Example Mobile went up €2.50€15.00 since 14 Oct',
      'New recurring payment: Example Gym€20.50 · first on 20 Oct',
      'One-off purchase: Example Furniture€480.00 on 2 Nov · Shopping',
    ]);
    const coming = homePage.section('Coming up');
    await expect(coming.getByRole('listitem')).toHaveText([
      '1 late payment',
      'Example MobileSat 14 Nov€15.00',
    ]);
    const latest = homePage.section('Latest transactions');
    await expect(latest.getByRole('listitem')).toHaveCount(6);
    const sections = await page
      .getByRole('main')
      .getByRole('region')
      .evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')));
    expect(sections).toEqual([
      'This month',
      'Needs you',
      'Stands out this month',
      'Coming up',
      'Latest transactions',
    ]);
    await expectAccessible(page);

    for (const [link, href] of [
      [homePage.pace, '/trends'],
      [homePage.balance, '/accounts'],
      [
        standsOut.getByRole('link', {name: /^Shopping is/}),
        '/trends/categories/SHOPPING?period=month',
      ],
      [
        standsOut.getByRole('link', {name: /^Example Mobile went up/}),
        `/upcoming?series=${PHONE_KEY}`,
      ],
      [
        standsOut.getByRole('link', {name: /^New recurring payment/}),
        `/upcoming?series=${GYM_KEY}`,
      ],
      [
        standsOut.getByRole('link', {name: /^One-off purchase/}),
        '/transactions?transactionId=00000000-0000-4000-8000-0000000009f1',
      ],
      [coming.getByRole('link', {name: '1 late payment'}), '/upcoming'],
      [coming.getByRole('link', {name: /^Example Mobile/}), `/upcoming?series=${PHONE_KEY}`],
      [coming.getByRole('link', {name: 'All'}), '/upcoming'],
      [
        latest.getByRole('link', {name: /^Example Shop 1 /}),
        '/transactions?transactionId=00000000-0000-4000-8000-000000000001',
      ],
      [latest.getByRole('link', {name: 'All'}), '/transactions'],
    ] as const)
      await expect(link).toHaveAttribute('href', href);
  });

  test('a line about a recurring payment opens it, and hiding the payment there takes the line off Home', async ({
    page,
    homePage,
  }) => {
    await mockSyntheticHome(page);
    let hidden = false;
    await page.route('**/bank-transactions/stands-out?**', (route) =>
      fulfillJson(route, hidden ? NO_STANDS_OUT : homeStandsOut()),
    );
    await page.route(`**/recurring-series/${PHONE_KEY}/hidden`, (route) => {
      hidden = true;
      return route.fulfill({status: 204});
    });
    await page.goto('/');
    const standsOut = homePage.section('Stands out this month');
    await standsOut.getByRole('link', {name: /^Example Mobile went up/}).click();
    const detail = page.getByRole('region', {name: 'Recurring payment details'});
    await expect(detail).toContainText('Example Mobile');
    await detail.getByRole('switch', {name: 'Hide from recurring bills and totals'}).click();
    await expect(page.getByText('Hidden from recurring payments.')).toBeVisible();
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Home', exact: true})
      .click();
    await expect(homePage.section('Latest transactions').getByRole('listitem')).toHaveCount(8);
    await expect(standsOut).toHaveCount(0);
  });

  test('a category below its usual reads so, and a month with nothing unusual gives the section’s place to the latest transactions', async ({
    page,
    homePage,
  }) => {
    await mockSyntheticHome(page);
    let standsOut: StandsOut = {
      ...NO_STANDS_OUT,
      items: [
        {
          kind: 'CATEGORY_BELOW',
          category: 'GROCERIES',
          spending: '240.00',
          usual: '410.00',
          through: '2026-11-04',
        },
      ],
    };
    await page.route('**/bank-transactions/stands-out?**', (route) =>
      fulfillJson(route, standsOut),
    );
    await page.goto('/');
    const latest = homePage.section('Latest transactions').getByRole('listitem');
    await expect(homePage.section('Stands out this month').getByRole('listitem')).toHaveText([
      'Groceries is €170 below usual€240 so far · usually €410 by 4 Nov',
    ]);
    await expect(latest).toHaveCount(6);

    standsOut = NO_STANDS_OUT;
    await page.reload();
    await expect(latest).toHaveCount(8);
    await expect(homePage.section('Stands out this month')).toHaveCount(0);
  });

  test('without a usual month the line ends with the data, and breaks only at missing days before that', async ({
    page,
    homePage,
  }) => {
    const history = homeHistory();
    const paceOf = history.paceOf;
    history.paceOf = (asOf) => ({
      ...paceOf(asOf),
      lastCoveredDay: '2026-11-08',
      daily: Array.from({length: 8}, (_, index) => ({
        day: index + 1,
        spending: '10.00',
        cumulative: `${(index + 1) * 10}.00`,
      })),
      uncovered: [
        {from: 3, to: 4},
        {from: 9, to: 12},
      ],
      usual: null,
    });
    await mockSyntheticHome(page, {history});
    await page.goto('/');
    await expect(homePage.paceLine).toHaveAttribute('aria-valuemax', '8');
    await expect(homePage.monthBand.getByTestId('pace-run')).toHaveCount(2);
  });

  test('pointing at the line or moving along it with the keys shows a day and the usual by then', async ({
    page,
    homePage,
  }) => {
    const history = homeHistory();
    const paceOf = history.paceOf;
    history.paceOf = (asOf) => {
      const pace = paceOf(asOf);
      return {
        ...pace,
        spending: '1400.00',
        uncovered: [
          {from: 2, to: 2},
          {from: 6, to: 7},
        ],
        daily: pace.daily.map((day) => ({...day, cumulative: day.day < 4 ? '300.00' : '1400.00'})),
      };
    };
    await mockSyntheticHome(page, {history});
    await page.goto('/');
    await expect(homePage.paceNote).toHaveText('€200 more than usual by 5 Nov');
    const line = homePage.paceLine;
    const reading = homePage.monthBand.getByTestId('pace-reading');
    const {x, y, width} = await boxOf(line);
    const pointAt = (day: number) => page.mouse.move(x + (width * (day - 1)) / 29, y + 20);

    await pointAt(3);
    await expect(reading).toHaveText('3 Nov€300 spent€1,200 usual');
    await pointAt(2);
    await expect(reading).toHaveText('2 Nov€1,200 usualNo data for this day');
    await pointAt(6);
    await expect(reading).toHaveText('6 Nov€1,200 usualNo data for this day');
    // Of the days to come, only the usual is known.
    await pointAt(10);
    await expect(reading).toHaveText('10 Nov€1,200 usual');
    await page.mouse.move(0, 0);
    await expect(reading).toHaveCount(0);

    await expect(line).toHaveAccessibleName('Spending by day in November');
    await homePage.pace.focus();
    await page.keyboard.press('Tab');
    await expect(line).toBeFocused();
    await expect(line).toHaveAttribute('aria-valuetext', '5 Nov, €1,400 spent, €1,200 usual');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('ArrowLeft');
    await expect(line).toHaveAttribute('aria-valuetext', '3 Nov, €300 spent, €1,200 usual');
    await expect(reading).toHaveText('3 Nov€300 spent€1,200 usual');
    await page.keyboard.press('End');
    await expect(line).toHaveAttribute('aria-valuenow', '30');
    await page.keyboard.press('Escape');
    await expect(reading).toHaveCount(0);
  });

  test('a month without data yet says how far the data runs, dates the balance and gives the free rows to the latest transactions', async ({
    page,
    homePage,
  }) => {
    const history = homeHistory();
    const paceOf = history.paceOf;
    history.paceOf = (asOf) => ({
      ...paceOf(asOf),
      daily: [],
      spending: '0.00',
      lastCoveredDay: '2026-10-28',
    });
    await mockSyntheticHome(page, {
      history,
      connections: [{...HOME_CONNECTION, lastSuccessfulSyncAt: '2026-10-28T09:00:00.000Z'}],
    });
    await mockJson(
      page,
      '**/recurring-series?**',
      recurringLists([{thisMonth: due('2026-11-20')}]),
    );
    await page.goto('/');

    await expect(homePage.paceNote).toHaveText('Your data ends on 28 Oct');
    await expect(page.getByTestId('pace-line')).toHaveCount(0);
    await expect(homePage.balance).toContainText('Balance on 28 Oct');
    await expect(homePage.balanceNote).toHaveText('Nothing due soon');
    await expect(homePage.section('Latest transactions').getByRole('listitem')).toHaveCount(12);
    await expect(homePage.section('Coming up')).toHaveCount(0);
  });

  test('due by adds up the late and coming bills in the main currency, and Coming up shows six rows with the late ones as one', async ({
    page,
    homePage,
  }) => {
    await mockSyntheticHome(page);
    const pound = {name: 'Example Abroad', currency: 'GBP', typicalAmount: '90.00'};
    let lists = recurringLists(
      [
        {name: 'Example Late', typicalAmount: '40.00', thisMonth: due('2026-11-02', '2026-11-04')},
        {
          name: 'Example Weekly',
          typicalAmount: '10.00',
          thisMonth: due('2026-11-05', '2026-11-12', '2026-11-19', '2026-11-26'),
        },
        {name: 'Example Gym', typicalAmount: '20.50', thisMonth: due('2026-11-06')},
        {...pound, thisMonth: due('2026-11-03', '2026-11-07')},
        {name: 'Example Phone', thisMonth: due('2026-11-18')},
      ],
      [
        {
          name: 'Example Employer',
          typicalAmount: '3000.00',
          thisMonth: due('2026-11-01', '2026-11-13'),
        },
      ],
    );
    await page.route('**/recurring-series?**', (route) => fulfillJson(route, lists));
    await page.goto('/');

    // Two late payments of €40, three weekly ones of €10, the gym's €20.50 and the phone's €15.
    await expect(homePage.balanceNote).toHaveText('€146 due by 19 Nov');
    const coming = homePage.section('Coming up');
    await expect(coming.getByRole('listitem')).toHaveText([
      '4 late payments',
      'Example WeeklyToday€10.00',
      'Example GymTomorrow€20.50',
      'Example AbroadSat 7 Nov£90.00',
      'Example WeeklyThu 12 Nov€10.00',
      'Example EmployerFri 13 Nov+€3,000.00',
    ]);
    await expect(coming.getByRole('link', {name: '2 more'})).toBeVisible();

    lists = recurringLists([{...pound, thisMonth: due('2026-11-07')}]);
    await page.reload();
    await expect(coming.getByRole('listitem')).toHaveText(['Example AbroadSat 7 Nov£90.00']);
    await expect(homePage.balanceNote).toHaveText('Nothing due in EUR by 19 Nov');

    for (const [late, note] of [
      [recurringLists([{thisMonth: due('2026-11-04')}]), '€15 due by 19 Nov'],
      [recurringLists([{...pound, thisMonth: due('2026-11-04')}]), 'Nothing due in EUR by 19 Nov'],
      [recurringLists([], [{thisMonth: due('2026-11-04')}]), 'Nothing due soon'],
    ] as const) {
      lists = late;
      await page.reload();
      await expect(coming.getByRole('listitem')).toHaveText(['1 late payment']);
      await expect(homePage.balanceNote).toHaveText(note);
    }
  });

  test('Needs you lists a bank that stopped, then one whose access ends soon, and Reconnect goes to the bank', async ({
    page,
    homePage,
  }) => {
    await mockSyntheticHome(page, {
      connections: [
        {
          ...consentEndingIn('00000000-0000-4000-8000-0000000000d1', 3),
          aspspName: 'Sample Bank',
          syncStatus: 'RATE_LIMITED',
        },
        // Refused by the bank before the date its access was to end.
        {
          ...consentEndingIn('00000000-0000-4000-8000-0000000000d2', 3),
          syncStatus: 'EXPIRED',
        },
        {
          ...consentEndingIn('00000000-0000-4000-8000-0000000000d3', 10),
          aspspName: 'Example Later Bank',
        },
        {
          ...HOME_CONNECTION,
          id: '00000000-0000-4000-8000-0000000000d5',
          consentValidUntil: '2026-11-05T19:00:00.000Z',
          aspspName: 'Example Evening Bank',
        },
      ],
    });
    const bank = 'https://bank.example.com/authorize';
    await page.route(bank, (route) =>
      route.fulfill({contentType: 'text/html', body: '<h1>Example Bank</h1>'}),
    );
    const started: unknown[] = [];
    await page.route('**/bank-connections/authorize', (route) => {
      started.push(route.request().postDataJSON());
      return fulfillJson(route, {authorizationUrl: bank}, 201);
    });
    await page.goto('/');
    const needs = homePage.section('Needs you').getByRole('listitem');
    await expect(needs).toHaveText([
      'Reconnect Example BankIts access ended, so it no longer syncsReconnect',
      'Reconnect Sample BankIts access ends in 3 daysReconnect',
      'Reconnect Example Evening BankIts access ends todayReconnect',
      /^3 uncategorized/,
    ]);
    for (const index of [0, 1]) {
      await page.goto('/');
      await needs.nth(index).getByRole('button', {name: 'Reconnect'}).click();
      await expect(page).toHaveURL(bank);
    }
    expect(started).toEqual([
      {aspspName: 'Example Bank', aspspCountry: 'NL'},
      {aspspName: 'Sample Bank', aspspCountry: 'NL'},
    ]);
  });
});

test.describe('Home navigation badges', () => {
  test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

  test('Transactions counts what is uncategorized and Accounts flags a bank to reconnect', async ({
    page,
    homePage,
  }) => {
    const expired: BankConnection = {
      ...HOME_CONNECTION,
      id: '00000000-0000-4000-8000-0000000000c2',
      aspspName: 'Sample Bank',
      status: 'EXPIRED',
      syncStatus: 'EXPIRED',
    };
    await mockSyntheticHome(page, {connections: [HOME_CONNECTION, expired]});
    await page.goto('/');

    const primary = page.getByRole('navigation', {name: 'Primary'}).first();
    // Two the AI could not place and one failed; the five still categorizing are not counted.
    const transactions = primary.getByRole('link', {name: 'Transactions, 3 uncategorized'});
    await expect(transactions.getByText('3', {exact: true}).filter({visible: true})).toBeVisible();
    await expect(
      primary.getByRole('link', {name: 'Accounts, a bank needs attention'}),
    ).toBeVisible();
    // A retained expired bank still counts towards the totals.
    await expect(homePage.balanceFigure).toHaveText('€48,600');

    await transactions.click();
    await expect(page).toHaveURL(/\/transactions/);
  });

  test('without bank sync, banks left from before flag nothing, ask for nothing and date their balance', async ({
    page,
    homePage,
  }) => {
    const leftover: BankConnection = {
      ...HOME_CONNECTION,
      status: 'EXPIRED',
      syncStatus: 'EXPIRED',
      lastSuccessfulSyncAt: '2025-10-14T09:00:00.000Z',
    };
    await mockSyntheticHome(page, {
      connections: [
        leftover,
        {...consentEndingIn('00000000-0000-4000-8000-0000000000d4', 3), bankAccounts: []},
      ],
    });
    await mockJson(page, '**/accounts/me', createAccount({bankSyncEnabled: false}));
    await page.goto('/');

    const primary = page.getByRole('navigation', {name: 'Primary'}).first();
    await expect(primary.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
    await expect(primary.getByRole('link', {name: /attention|reconnecting/})).toHaveCount(0);
    await expect(homePage.section('Needs you').getByRole('listitem')).toHaveText([
      /^3 uncategorized/,
    ]);
    await expect(homePage.balance).toContainText('Balance on 14 Oct 2025');
    await expect(homePage.balanceFigure).toHaveText('€24,300');
  });

  const expired: BankConnection = {
    ...HOME_CONNECTION,
    id: '00000000-0000-4000-8000-0000000000c9',
    status: 'EXPIRED',
    syncStatus: 'EXPIRED',
  };

  test('Accounts flags a bank whose consent ends within a week, and its row asks to reconnect', async ({
    page,
  }) => {
    await mockSyntheticHome(page, {
      connections: [consentEndingIn('00000000-0000-4000-8000-0000000000c3', 3)],
    });
    await mockJson(page, '**/bank-connections/aspsps', []);
    await page.goto('/');
    const connections = page
      .getByRole('navigation', {name: 'Primary'})
      .first()
      .getByRole('link', {name: 'Accounts, a bank needs reconnecting soon'});
    await expect(connections).toBeVisible();

    await connections.click();
    await expect(page).toHaveURL(/\/accounts$/);
    const notice = page.getByTestId('bank-problem');
    await expect(notice).toContainText('Access ends in 3 days · reconnect to keep syncing');
  });

  test('a bank with a sync problem whose consent ends soon leads with reconnecting', async ({
    page,
  }) => {
    await mockSyntheticHome(page, {
      connections: [
        {...consentEndingIn('00000000-0000-4000-8000-0000000000ca', 3), syncStatus: 'RATE_LIMITED'},
      ],
    });
    await mockJson(page, '**/bank-connections/aspsps', []);
    await page.goto('/accounts');
    const notice = page.getByTestId('bank-problem');
    await expect(notice).toHaveCount(1);
    await expect(notice).toContainText('Access ends in 3 days');
  });

  for (const {name, connections, label} of [
    {
      name: 'consent ending in 10 days carries no badge',
      connections: [consentEndingIn('00000000-0000-4000-8000-0000000000c4', 10)],
      label: 'Accounts',
    },
    {
      name: 'several banks ending soon read as a count',
      connections: [
        consentEndingIn('00000000-0000-4000-8000-0000000000c5', 1),
        consentEndingIn('00000000-0000-4000-8000-0000000000c6', 6),
      ],
      label: 'Accounts, 2 banks need reconnecting soon',
    },
    {
      name: 'a bank with a sync problem whose consent also ends soon is named for both',
      connections: [
        {
          ...consentEndingIn('00000000-0000-4000-8000-0000000000c8', 3),
          syncStatus: 'RATE_LIMITED' as const,
          lastSuccessfulSyncAt: '2026-11-03T11:00:00.000Z',
        },
      ],
      label: 'Accounts, a bank needs attention and a bank needs reconnecting soon',
    },
    {
      name: 'a broken bank and one ending soon are named together',
      connections: [expired, consentEndingIn('00000000-0000-4000-8000-0000000000c7', 3)],
      label: 'Accounts, a bank needs attention and a bank needs reconnecting soon',
    },
  ]) {
    test(`Accounts badge: ${name}`, async ({page}) => {
      await mockSyntheticHome(page, {connections});
      await page.goto('/');
      const link = page
        .getByRole('navigation', {name: 'Primary'})
        .first()
        .getByRole('link', {name: label, exact: true});
      await expect(link).toBeVisible();
      await expect(link.locator('i')).toHaveCount(label === 'Accounts' ? 0 : 1);
    });
  }

  test('without anything to categorize or reconnect, the tabs carry no badge and Needs you steps aside', async ({
    page,
    homePage,
  }) => {
    await mockSyntheticHome(page, {
      reviewCounts: {
        needsReview: 0,
        categorizationFailed: 0,
        categorizing: 4,
        missingBaseAmount: 2,
        uncategorized: 0,
        waiting: 0,
        waitingUntil: null,
        waitingLast: null,
      },
    });
    await page.goto('/');
    const primary = page.getByRole('navigation', {name: 'Primary'}).first();
    await expect(homePage.paceFigure).toBeVisible();
    await expect(homePage.section('Latest transactions').getByRole('listitem')).toHaveCount(8);
    await expect(homePage.section('Needs you')).toHaveCount(0);
    await expect(primary.getByRole('link', {name: 'Transactions', exact: true})).toHaveText(
      'Transactions',
    );
    await expect(primary.getByRole('link', {name: 'Accounts', exact: true})).toBeVisible();
  });

  test("on a phone, the dock counts what is uncategorized and Home's Accounts link flags a bank to reconnect", async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await mockSyntheticHome(page, {
      connections: [{...HOME_CONNECTION, status: 'EXPIRED', syncStatus: 'EXPIRED'}],
    });
    await page.goto('/');
    const dock = page.getByRole('navigation', {name: 'Primary'});
    await expect(dock.getByRole('link', {name: 'Transactions, 3 uncategorized'})).toBeVisible();
    const accounts = page
      .getByTestId('app-phone-header')
      .getByRole('link', {name: 'Accounts, a bank needs attention'});
    await expect(accounts.locator('i')).toBeVisible();
    await accounts.click();
    await expect(page).toHaveURL(/\/accounts/);
  });
});

test.describe('Home on a phone', () => {
  test.use({
    storageState: {cookies: [], origins: []},
    timezoneId: 'Europe/Amsterdam',
    viewport: {width: 390, height: 844},
    hasTouch: true,
  });

  test('fits the screen, and the balance leaves out a hidden account', async ({page, homePage}) => {
    const hidden = {
      ...HOME_CONNECTION.bankAccounts[0],
      id: '00000000-0000-4000-8000-0000000000a9',
      currentBalanceAmount: '900.00',
      currentBalanceInBaseCurrency: '900.00',
      isHidden: true,
    };
    await mockSyntheticHome(page, {
      connections: [{...HOME_CONNECTION, bankAccounts: [...HOME_CONNECTION.bankAccounts, hidden]}],
    });
    await page.goto('/');
    await expect(homePage.paceFigure).toHaveText('€1,200');
    await expect(homePage.balanceFigure).toHaveText('€24,300');
    await expectLoaded(page.getByRole('main'));
    await expectNoHorizontalOverflow(page);
  });

  test('tapping the line shows that day until a tap elsewhere', async ({page, homePage}) => {
    await mockSyntheticHome(page);
    await page.goto('/');
    const reading = homePage.monthBand.getByTestId('pace-reading');
    const line = await boxOf(homePage.paceLine);
    // The 15th, when the rest of a usual month's spending lands.
    await page.touchscreen.tap(line.x + (line.width * 14) / 29, line.y + 10);
    await expect(reading).toHaveText(/^15 Nov€[\d,]+ usual$/);
    await page.getByRole('heading', {level: 1}).tap();
    await expect(reading).toHaveCount(0);
  });

  test('Needs you says how many transactions wait to be categorized and from which day, opens them, and can be closed', async ({
    page,
    homePage,
  }) => {
    await mockSyntheticHome(page, {
      reviewCounts: {
        ...HOME_REVIEW_COUNTS,
        waiting: 1240,
        waitingUntil: '2026-12-03',
        waitingLast: '2026-12-28',
      },
    });
    await page.goto('/');
    const waiting = homePage.section('Needs you').getByTestId('need-waiting');
    for (const width of [390, 1440]) {
      await page.setViewportSize({width, height: 844});
      await expect(waiting.getByTestId('need-title')).toHaveText(
        '1,240 transactions will be categorized from 3 Dec',
      );
      await expect(waiting.getByTestId('need-detail')).toHaveText(
        'You can choose their categories yourself now',
      );
      await expectNoHorizontalOverflow(page);
    }

    await waiting.getByRole('link', {name: 'Show'}).click();
    await expect(page).toHaveURL(/\/transactions\?waiting=true/);
    await page.goBack();
    await waiting.getByRole('button', {name: 'Close'}).click();
    await expect(waiting).toHaveCount(0);
    await page.reload();
    await expect(homePage.section('Needs you')).toBeVisible();
    await expect(waiting).toHaveCount(0);
  });
});
