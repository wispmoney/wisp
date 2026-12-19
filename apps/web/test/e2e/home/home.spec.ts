import type {BankConnection, RecurringSeries, StandsOut} from '@wisp/contracts';

import {
  HOME_ACCOUNTS_USER_AUTH_FILE,
  HOME_GAP_USER_AUTH_FILE,
  HOME_SHORT_USER_AUTH_FILE,
  HOME_USER_AUTH_FILE,
} from '../../constants/auth.constants';
import {createAccount} from '../../data/account.data';
import {
  GYM_KEY,
  HOME_ACCOUNT_ID,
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
import {boxOf, expectLoaded, expectNoHorizontalOverflow, pageScroller} from '../../utils/layout';

test.describe('Home without banks', () => {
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

const SEEDED_NOW = new Date('2026-10-20T12:00:00.000Z');

const SAVINGS = {
  ...HOME_CONNECTION.bankAccounts[0],
  id: '00000000-0000-4000-8000-0000000000a2',
  name: 'Example Savings',
};

test.describe('Home', () => {
  test.use({storageState: HOME_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test.beforeEach(async ({page}) => {
    await page.clock.setFixedTime(SEEDED_NOW);
  });

  for (const {device, viewport} of [
    {device: 'phone', viewport: {width: 390, height: 844}},
    {device: 'desktop', viewport: {width: 1280, height: 900}},
  ]) {
    test(`on a ${device}, reads spending against usual on any day, opens the same transactions as the chart and its table, and comes back to that day`, async ({
      page,
      homePage,
    }) => {
      test.slow();
      await page.setViewportSize(viewport);
      await page.goto('/');
      await expect(homePage.heldBack).toHaveText(
        'Savings has no data after 2 Oct Leave out Savings',
      );
      await expect(homePage.spendingFigure).toHaveText('€965.00');
      await expect(homePage.spendingDelta).toHaveText('€15.00 more than usual Usual €950.00');
      await expectAccessible(page);

      const chartTop = async () => (await boxOf(homePage.chart)).y;
      const top = await chartTop();
      await homePage.heldBack.getByRole('button', {name: 'Leave out Savings'}).click();
      await expect(homePage.spending.getByTestId('scope-band')).toHaveText(
        'Current account Show all accounts',
      );
      expect(await chartTop()).toBe(top);
      await expect(homePage.spending.getByRole('link', {name: 'Show all accounts'})).toBeFocused();
      await page.goBack();
      await expect(
        homePage.heldBack.getByRole('button', {name: 'Leave out Savings'}),
      ).toBeFocused();
      await page.goForward();
      await expect(homePage.spending.getByRole('link', {name: 'Show all accounts'})).toBeFocused();
      await expect(homePage.spendingFigure).toHaveText('€1,109.09');
      await expect(homePage.chart).toHaveAttribute(
        'aria-valuetext',
        '14 October, €1,109.09 spent, usual €1,094.05',
      );

      await homePage.chart.focus();
      await page.keyboard.press('Home');
      for (let day = 1; day < 4; day++) await page.keyboard.press('ArrowRight');
      await expect(homePage.spendingDelta).toHaveText('€41.20 more than usual Usual €950.00');
      await page.keyboard.press('ArrowRight');
      await expect(homePage.chart).toHaveAttribute(
        'aria-valuetext',
        '5 October, €1,011.20 spent, usual €1,012.38',
      );
      await expect(homePage.spendingFigure).toHaveText('€1,011.20');
      await expect(homePage.spendingDelta).toHaveText('€1.18 less than usual Usual €1,012.38');

      await page.keyboard.press('End');
      await expect(homePage.chart).toHaveAttribute('aria-valuetext', '19 October, no data');
      await expect(homePage.spendingFigure).not.toContainText('€');
      await expect(homePage.spendingDelta).toHaveText('No data for 19 October');

      for (let day = 19; day > 12; day--) await page.keyboard.press('ArrowLeft');
      await expect(homePage.spending.getByTestId('only-day-link')).toHaveText(
        'Only 12 Oct, -€15.00',
      );

      const strip = page.getByTestId('bank-transactions-summary-strip');
      const list = page.getByRole('main');
      const amsterdamDay = (day: string) => new Date(`${day}T00:00:00+02:00`).toISOString();
      const opened = () => new URL(page.url()).searchParams;

      const history = await page.evaluate(() => window.history.length);
      await page.getByRole('button', {name: 'Daily figures'}).click();
      const table = page.getByTestId('daily-figures');
      const row = (day: string) => table.getByRole('row', {name: new RegExp(`^${day} `)});
      await expect(row('4 October')).toHaveText(/€991\.20.*€950\.00.*€41\.20/);
      await expect(row('6 October')).toHaveText(/€1,011\.20.*€0\.00/);
      await expect(row('12 October')).toHaveText(/€1,089\.10.*-€15\.00/);
      await expect(row('19 October')).toHaveText(/No data/);
      await row('5 October').getByRole('link', {name: '€1,011.20'}).click();
      await expect(page).toHaveURL(/\/transactions\?/);
      expect(JSON.parse(opened().get('date')!)).toEqual({
        from: amsterdamDay('2026-10-01'),
        to: amsterdamDay('2026-10-05'),
      });
      await expect(strip).toContainText('€1,011.20');
      expect(await page.evaluate(() => window.history.length)).toBe(history + 1);
      await page.goBack();
      await expect(homePage.chart).toHaveAttribute(
        'aria-valuetext',
        '5 October, €1,011.20 spent, usual €1,012.38',
      );
      await expect(page.getByRole('button', {name: 'Daily figures'})).toBeFocused();

      await homePage.chart.focus();
      for (let day = 5; day < 13; day++) await page.keyboard.press('ArrowRight');
      await expect(homePage.spendingFigure).toHaveText('€1,109.09');
      const scrolled = await pageScroller(page).evaluate((scroller) => {
        scroller.scrollTop = 40;
        return scroller.scrollTop;
      });
      await homePage.spendingFigure.click();

      await expect(page).toHaveURL(/\/transactions\?/);
      expect(JSON.parse(opened().get('date')!)).toEqual({
        from: amsterdamDay('2026-10-01'),
        to: amsterdamDay('2026-10-13'),
      });
      expect(JSON.parse(opened().get('cashFlows')!)).toEqual(['SPENDING']);
      expect(opened().get('baseAmount')).toBe('PRESENT');
      await expect(strip).toContainText('€1,109.09');
      await expect(list.getByText('Example Market', {exact: true}).first()).toBeVisible();
      await expect(list.getByText('Alex Example')).toHaveCount(0);
      await expect(list.getByText('Example Travel Shop')).toHaveCount(0);

      await page.goBack();
      await expect(homePage.chart).toHaveAttribute(
        'aria-valuetext',
        '13 October, €1,109.09 spent, usual €1,094.05',
      );
      await expect(homePage.spending.getByTestId('scope-band')).toContainText('Current account');
      await expect(homePage.spendingFigure).toBeFocused();
      await expect
        .poll(() => pageScroller(page).evaluate(({scrollTop}) => scrollTop))
        .toBe(scrolled);

      await homePage.spending.getByRole('link', {name: /^Net flow/}).click();
      await expect(page).toHaveURL(/\/transactions\?/);
      await expect(list.getByText('Example Market', {exact: true}).first()).toBeVisible();
      await expect(list.getByText('Alex Example')).toHaveCount(0);
      await page.goBack();

      await page
        .getByRole('navigation', {name: 'Primary'})
        .getByRole('link', {name: 'Home'})
        .click();
      await expect(homePage.heldBack).toBeVisible();
      await expect(homePage.spendingFigure).toHaveText('€965.00');
    });
  }

  test('dragging along the chart reads each day without a request or a history entry, and the page scrolls', async ({
    page,
    homePage,
  }) => {
    await page.setViewportSize({width: 390, height: 640});
    await page.goto('/');
    await expect(homePage.spendingFigure).toHaveText('€965.00');
    await homePage.heldBack.getByRole('button', {name: 'Leave out Savings'}).click();
    await expect(homePage.spendingFigure).toHaveText('€1,109.09');

    const requests: string[] = [];
    page.on('request', (request) => requests.push(request.url()));
    const history = await page.evaluate(() => window.history.length);
    const box = await boxOf(homePage.chart);
    const xOf = (day: number) => box.x + (box.width * (day - 1)) / 18;
    await page.mouse.move(xOf(1), box.y + box.height / 2);
    await page.mouse.down();
    await page.mouse.move(xOf(8), box.y + box.height / 2, {steps: 6});
    await expect(homePage.spendingFigure).toHaveText('€1,040.10');
    await page.mouse.move(xOf(4), box.y + box.height / 2, {steps: 4});
    await page.mouse.up();
    await expect(homePage.spendingFigure).toHaveText('€991.20');
    expect(requests).toEqual([]);
    expect(await page.evaluate(() => window.history.length)).toBe(history);

    await page.mouse.wheel(0, 400);
    await expect
      .poll(() => pageScroller(page).evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
    await expect(homePage.chart).toHaveCSS('touch-action', 'pan-y pinch-zoom');
  });
});

test.describe('Home with an account that is behind or new', () => {
  test.use({storageState: HOME_ACCOUNTS_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test('an out-of-date account counts without holding the reading back, a new account says when it starts, and the figure opens the same total', async ({
    page,
    homePage,
  }) => {
    await page.clock.setFixedTime(SEEDED_NOW);
    await page.goto('/');
    await expect(homePage.spendingFigure).toHaveText('€1,020.40');
    await expect(homePage.heldBack).toHaveCount(0);
    await expect(homePage.spending.getByTestId('out-of-date')).toHaveText(
      'Old card has no data after 31 Aug. Its transactions still count.',
    );
    await expect(homePage.spendingDelta).toContainText('New account counts from 6 Oct');
    await homePage.spendingFigure.click();
    await expect(page.getByTestId('bank-transactions-summary-strip')).toContainText('€1,020.40');
  });
});

test.describe('Home with missing days', () => {
  test.use({storageState: HOME_GAP_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test('days a statement gap leaves out read as no data, the month is not compared with usual, and the figure opens the same total', async ({
    page,
    homePage,
  }) => {
    await page.clock.setFixedTime(SEEDED_NOW);
    await page.goto('/');
    await expect(homePage.spendingFigure).toHaveText('€70.00');
    await expect(homePage.spendingDelta).toHaveText(
      'Not compared with usual. Joint account has no data for 5 – 6 Oct',
    );
    await expect(homePage.spending.getByTestId('usual-line')).toHaveCount(0);
    await homePage.chart.focus();
    await page.keyboard.press('Home');
    for (let day = 1; day < 5; day++) await page.keyboard.press('ArrowRight');
    await expect(homePage.chart).toHaveAttribute('aria-valuetext', '5 October, no data');
    await expect(homePage.spendingDelta).toHaveText('No data for 5 October');
    await expect(homePage.spending.getByTestId('only-day-link')).toHaveCount(0);
    await page.keyboard.press('Escape');
    await homePage.spendingFigure.click();
    await expect(page.getByTestId('bank-transactions-summary-strip')).toContainText('€70.00');
  });
});

test.describe('Home with too little history', () => {
  test.use({storageState: HOME_SHORT_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test('the reading says there is not enough history to compare with usual, and the figure opens the same total', async ({
    page,
    homePage,
  }) => {
    await page.clock.setFixedTime(SEEDED_NOW);
    await page.goto('/');
    await expect(homePage.spendingFigure).toHaveText('€70.50');
    await expect(homePage.spendingDelta).toHaveText('Not enough history to compare with usual');
    await expect(homePage.spending.getByTestId('usual-line')).toHaveCount(0);
    await homePage.spendingFigure.click();
    await expect(page.getByTestId('bank-transactions-summary-strip')).toContainText('€70.50');
  });
});

test.describe('Home on reopen', () => {
  test.use({storageState: HOME_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test('reopening the app lands on Home with its saved figures while they refresh', async ({
    page,
    homePage,
  }) => {
    await page.clock.install({time: SEEDED_NOW});
    await page.goto('/');
    await expect(homePage.spendingFigure).toHaveText('€965.00');
    await expect
      .poll(() =>
        page.evaluate(() => localStorage.getItem('wisp-offline-cache')?.includes('home-spending')),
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
    await page.route(`${API_URL}/**`, async (route) => {
      const {pathname} = new URL(route.request().url());
      if (['fetch', 'xhr'].includes(route.request().resourceType()) && pathname !== '/accounts/me')
        await held;
      await route.fallback();
    });
    try {
      await page.goto('/');
      await homePage.expectToBeOnPage();
      await expect(homePage.spendingFigure).toHaveText('€965.00');
      await expect(homePage.balance).toContainText('€7,584.60');
    } finally {
      release();
    }
  });
});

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
    await mockSyntheticHome(page);
    await mockJson(page, '**/bank-transactions/stands-out?**', homeStandsOut());
    await page.goto('/');

    await expect(homePage.spendingFigure).toHaveText('€1,200.00');
    await expect(homePage.spendingDelta).toHaveText('Same as usual Usual €1,200.00');
    await expect(homePage.balance).toContainText('Total balance€24,300.00Updated 5 Nov');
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
      'Spending',
      'Needs you',
      'Stands out this month',
      'Coming up',
      'Latest transactions',
      'Total balance',
    ]);
    await expectAccessible(page);

    for (const [link, href] of [
      [homePage.spending.getByRole('link', {name: 'What changed?'}), '/trends'],
      [homePage.balance.getByRole('link', {name: 'Total balance'}), '/accounts'],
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

  test('Arrange Home moves a section, hides one and brings it back, and Home keeps that order', async ({
    page,
    homePage,
  }) => {
    await mockSyntheticHome(page);
    await mockJson(page, '**/bank-transactions/stands-out?**', homeStandsOut());
    await page.goto('/');
    const order = () =>
      page
        .getByRole('main')
        .getByRole('region')
        .evaluateAll((all) => all.map((one) => one.getAttribute('aria-label')));
    await expect(homePage.section('Latest transactions')).toBeVisible();

    await page.getByRole('button', {name: 'Arrange Home'}).click();
    const arrange = page.getByTestId('arrange-home');
    await arrange.getByRole('button', {name: 'Move Latest transactions up'}).click();
    await arrange.getByRole('switch', {name: 'Stands out this month'}).click();
    await page.keyboard.press('Escape');
    await expect
      .poll(order)
      .toEqual(['Spending', 'Needs you', 'Latest transactions', 'Coming up', 'Total balance']);

    await page.reload();
    await expect(homePage.section('Latest transactions')).toBeVisible();
    await expect
      .poll(order)
      .toEqual(['Spending', 'Needs you', 'Latest transactions', 'Coming up', 'Total balance']);
    await page.getByRole('button', {name: 'Arrange Home'}).click();
    await arrange.getByRole('switch', {name: 'Stands out this month'}).click();
    await page.keyboard.press('Escape');
    await expect
      .poll(order)
      .toEqual([
        'Spending',
        'Needs you',
        'Stands out this month',
        'Latest transactions',
        'Coming up',
        'Total balance',
      ]);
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

  test('without a usual month the chart has no usual line, and its line breaks at days without data', async ({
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
    await expect(homePage.chart).toHaveAttribute('aria-valuemax', '12');
    await expect(homePage.spending.getByTestId('spending-line')).toHaveCount(2);
    await expect(homePage.spending.getByTestId('missing-days')).toHaveCount(2);
    await expect(homePage.spending.getByTestId('usual-line')).toHaveCount(0);
    await expect(homePage.spendingDelta).toHaveText('Not enough history to compare with usual');
  });

  test('while the month has no data yet, Home opens on the month the data runs to, names the bank holding it back, and gives the free rows to the latest transactions', async ({
    page,
    homePage,
  }) => {
    const history = homeHistory();
    const paceOf = history.paceOf;
    history.paceOf = (asOf, period) => {
      if (period) {
        const october = paceOf(asOf, period);
        return {
          ...october,
          lastCoveredDay: '2026-10-28',
          daily: october.daily.slice(0, 28),
          scope: {...october.scope, through: '2026-10-28'},
        };
      }
      const november = paceOf(asOf);
      return {
        ...november,
        daily: [],
        spending: null,
        income: null,
        lastCoveredDay: '2026-10-28',
        scope: {
          ...november.scope,
          bankAccountIds: [HOME_ACCOUNT_ID, SAVINGS.id],
          heldBackBy: [{bankAccountId: SAVINGS.id, coveredThrough: '2026-10-28'}],
          through: null,
        },
      };
    };
    await mockSyntheticHome(page, {
      history,
      connections: [
        {
          ...HOME_CONNECTION,
          lastSuccessfulSyncAt: '2026-10-28T09:00:00.000Z',
          bankAccounts: [...HOME_CONNECTION.bankAccounts, SAVINGS],
        },
      ],
    });
    await mockJson(
      page,
      '**/recurring-series?**',
      recurringLists([{thisMonth: due('2026-11-20')}]),
    );
    await page.goto('/');

    await expect(homePage.spending.getByTestId('month-button')).toHaveText('1 – 28 Oct');
    await expect(homePage.heldBack).toHaveText(
      'Example Savings has no data after 28 Oct Leave out Example Savings',
    );
    await expect(homePage.chart).toHaveAttribute('aria-valuemax', '28');
    await expect(homePage.section('Latest transactions').getByRole('listitem')).toHaveCount(12);
    await expect(homePage.section('Coming up')).toHaveCount(0);
  });

  test('Coming up shows six rows with the late ones as one, in their own currencies', async ({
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
    const transactions = primary.getByRole('link', {name: 'Transactions, 3 uncategorized'});
    await expect(transactions.getByText('3', {exact: true}).filter({visible: true})).toBeVisible();
    await expect(
      primary.getByRole('link', {name: 'Accounts, a bank needs attention'}),
    ).toBeVisible();
    await expect(homePage.balance).toContainText('€48,600.00');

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
    await expect(homePage.balance).toContainText('€24,300.00Updated 14 Oct 2025');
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
    await expect(homePage.spendingFigure).toBeVisible();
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
    const accounts = page.getByTestId('app-phone-header').getByTestId('balance');
    await expect(accounts).toHaveAccessibleName(
      /^1 account · 5 Nov €24,300 ?, a bank needs attention$/,
    );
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
    await expect(homePage.spendingFigure).toHaveText('€1,200.00');
    await expect(homePage.balance).toContainText('1 account · 5 Nov€24,300');
    await expectLoaded(page.getByRole('main'));
    await expectNoHorizontalOverflow(page);
  });

  test('tapping the chart reads that day until Reset goes back to the latest day', async ({
    page,
    homePage,
  }) => {
    await mockSyntheticHome(page);
    await page.goto('/');
    await expect(homePage.chart).toHaveAttribute('aria-valuetext', /^5 November/);
    const chart = await boxOf(homePage.chart);
    await page.touchscreen.tap(chart.x + chart.width / 2, chart.y + chart.height / 2);
    await expect(homePage.chart).toHaveAttribute(
      'aria-valuetext',
      '3 November, €1,200.00 spent, usual €1,200.00',
    );
    await homePage.spending.getByRole('button', {name: 'Reset'}).tap();
    await expect(homePage.chart).toHaveAttribute('aria-valuetext', /^5 November/);
    await expect(homePage.spending.getByRole('button', {name: 'Reset'})).toHaveCount(0);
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
