import type {Page} from '@playwright/test';
import type {RecurringContinuationUpdate, ScopedRecurringSeriesLists} from '@wisp/contracts';

import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {
  barFills,
  chartBars,
  inspectBar,
  panelChart,
  themeColour,
  valueTicks,
} from '../../utils/panel-chart';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {
  closeDetails,
  detail,
  expectPropertiesOnOneLine,
  figureOf,
  hideSwitch,
  openSeries,
  paymentReadout,
  properties,
  row,
  section,
  showView,
} from '../../utils/upcoming';

const AS_OF = '2026-10-15';
const SIX_MONTHS = ['2026-04', '2026-05', '2026-06', '2026-07', '2026-08', '2026-09'];

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const bills = () =>
  fetchedThrough(AS_OF, [
    ...payments(
      'Example Gym',
      'HEALTH',
      [
        '2026-04-17',
        '2026-05-15',
        '2026-06-12',
        '2026-07-10',
        '2026-08-07',
        '2026-09-04',
        '2026-10-02',
      ].map((date) => [date, '-24.00']),
    ),
    ...payments('Example Streaming', 'ENTERTAINMENT', [
      ['2026-04-03', '-13.99'],
      ['2026-05-03', '-13.99'],
      ['2026-06-03', '-12.99'],
      ['2026-07-03', '-12.99'],
      ['2026-08-03', '-14.99'],
      ['2026-09-03', '-14.99'],
      ['2026-10-03', '-14.99'],
    ]),
    ...payments(
      'Example Energy',
      'HOUSING_AND_UTILITIES',
      ['61.00', '95.00', '48.00', '80.00', '77.00', '160.00'].map((amount, index) => [
        onDay(SIX_MONTHS, 10)[index],
        `-${amount}`,
      ]),
    ),
    ...payments(
      'Example Old Plan',
      'SERVICES',
      onDay(['2025-10', '2025-11', '2025-12', '2026-01', '2026-02', '2026-03'], 3).map((date) => [
        date,
        '-30.00',
      ]),
    ),
    ...payments(
      'Example Phone',
      'SERVICES',
      onDay(SIX_MONTHS, 23).map((date, index) => [date, index < 4 ? '-9.00' : '-5.50']),
    ),
    ...payments(
      'Example App Store',
      'SERVICES',
      onDay(SIX_MONTHS, 27).map((date) => [date, '-9.99']),
      {currency: 'USD', instructedAmount: '9.19', instructedCurrency: 'EUR'},
    ),
    ...payments('Example Insurance', 'INSURANCE', [
      ['2025-03-10', '-120.00'],
      ['2026-03-10', '-120.00'],
    ]),
    ...payments(
      'Example Employer',
      'INCOME',
      onDay(['2026-01', '2026-02', '2026-03', ...SIX_MONTHS], 25).map((date, index) => [
        date,
        index < 6 ? '2300.00' : '2500.00',
      ]),
    ),
    ...payments('Example Rentals', 'INCOME', [
      ['2026-07-20', '1800.00'],
      ['2026-08-20', '2600.00'],
      ['2026-09-20', '2200.00'],
    ]),
  ]);

async function coveredByMessage(page: Page) {
  const panel = page.locator('[data-side-sheet]');
  if ((await panel.count()) === 0) return 0;
  const message = await boxOf(toasts(page));
  return Math.max(0, message.x + message.width - (await boxOf(panel)).x);
}

for (const viewport of [
  {width: 1280, height: 800},
  {width: 390, height: 844},
]) {
  const wide = viewport.width >= 1024;

  test.describe(`bills paid and still due at ${viewport.width}px`, () => {
    test.use({viewport});

    test.beforeEach(async ({page, bankData}) => {
      await bankData(bills());
      await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
    });

    test('this month lists late bills, bills and income by day, the paid ones and yearly bills ahead, from one read', async ({
      page,
    }) => {
      const listReads: string[] = [];
      page.on('request', (request) => listReads.push(request.url()));
      await page.goto('/upcoming');

      await expect(page.getByRole('heading', {name: 'Upcoming', level: 1})).toBeVisible();
      await expect(figureOf(page)).toHaveText(
        'Left to pay in October€117.19Bills this month€38.99 paid of €156.18 · +€4,700.00 income to come',
      );
      expect(listReads.filter((url) => url.includes('/recurring-series?'))).toHaveLength(1);

      await expect(section(page, 'Late')).toContainText('Late-€78.50');
      await expect(row(section(page, 'Late'), 'Example Energy')).toContainText(
        'Expected 10 Oct · 5 days late',
      );
      await expect(row(section(page, 'Late'), 'Example Energy')).toContainText('about €79');
      await expect(row(section(page, 'Friday 23 October'), 'Example Phone')).toContainText(
        '−€3.50 since Aug',
      );
      await expect(row(section(page, 'Tuesday 27 October'), 'Example App Store')).toContainText(
        '€9.19',
      );
      await expect(row(section(page, 'Friday 30 October'), 'Example Gym')).toContainText(
        'Every 4 weeks',
      );
      await page.getByRole('button', {name: /^Paid in October/}).click();
      await expect(section(page, 'Paid in October').getByRole('listitem')).toHaveText([
        /Example Streaming.*Paid 3 Oct.*€14\.99/,
        /Example Gym.*Paid 2 Oct.*€24\.00/,
      ]);
      await expect(section(page, 'Tuesday 20 October')).toContainText('+€2,200.00');
      await expect(section(page, 'Sunday 25 October')).toContainText('+€2,500.00');
      await expect(row(section(page, 'March 2027'), 'Example Insurance')).toContainText(
        'Yearly · 10 Mar',
      );
      await expect(row(section(page, 'March 2027'), 'Example Insurance')).toContainText(
        '€10.00 a month',
      );
      const paidRow = row(section(page, 'Paid in October'), 'Example Gym');
      const [rowBox, tileBox] = await Promise.all([
        boxOf(paidRow.getByRole('button')),
        boxOf(paidRow.getByTestId('merchant-logo-tile')),
      ]);
      expect({row: rowBox.height, tile: [tileBox.width, tileBox.height]}).toEqual(
        wide ? {row: 44, tile: [24, 24]} : {row: 60, tile: [36, 36]},
      );
      await expectNoHorizontalOverflow(page);
    });

    test('a late bill opens its details at its address', async ({page}) => {
      await page.goto('/upcoming');
      await row(section(page, 'Late'), 'Example Energy').getByRole('button').click();
      await expect(page).toHaveURL(/[?&]series=[0-9a-f]{32}/);
      await expect(page.getByRole('dialog')).toHaveCount(wide ? 0 : 1);
      await closeDetails(page);
    });

    test('a late bill charts its last payments, and inspecting a bar shows that payment', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await row(section(page, 'Late'), 'Example Energy').getByRole('button').click();
      const header = detail(page).locator('header');
      await expect(header).toHaveText(
        'Recurring paymentabout €79Example EnergyMonthly · Housing and utilities',
      );
      await expect(
        detail(page).getByRole('img', {
          name: '6 payments from 10 Apr to 10 Sep, between €48.00 and €160.00. The dashed line marks the usual amount, €79. The table below lists every payment.',
        }),
      ).toBeVisible();
      const table = detail(page).getByRole('table', {name: 'Last 6 payments'}).getByRole('row');
      await expect(table).toHaveCount(7);
      await expect(table.nth(3)).toHaveText('10 Jun 2026€48.00');
      await expect(table.last()).toHaveText('10 Sep 2026€160.00');
      await expect(valueTicks(detail(page))).toHaveText([
        '€0',
        '€30',
        '€60',
        '€90',
        '€120',
        '€150',
        '€180',
      ]);
      const billFill = await themeColour(page, 'chart-primary');
      await expect.poll(() => barFills(detail(page))).toEqual([billFill]);
      await expect(panelChart(detail(page)).locator('.recharts-reference-line line')).toHaveCount(
        1,
      );
      const note = paymentReadout(page);
      const chartTitle = detail(page).getByRole('heading', {name: 'Last 6 payments'});
      await expect(note).toHaveText('');
      await animationsSettled(detail(page));
      const chartTop = (await boxOf(panelChart(detail(page)).locator('svg.recharts-surface'))).y;
      await inspectBar(page, chartBars(detail(page)).last());
      await expect(header).toHaveText(
        'Recurring payment€160.00Example EnergyMonthly · Housing and utilities',
      );
      await expect(note).toHaveText('On 10 Sep');
      const [noteBox, titleBox] = await Promise.all([boxOf(note), boxOf(chartTitle)]);
      expect(
        Math.abs(noteBox.y + noteBox.height / 2 - (titleBox.y + titleBox.height / 2)),
      ).toBeLessThan(2);
      expect(noteBox.x).toBeGreaterThan(titleBox.x + titleBox.width);
      expect((await boxOf(panelChart(detail(page)).locator('svg.recharts-surface'))).y).toBe(
        chartTop,
      );
      await inspectBar(page, chartBars(detail(page)).nth(2));
      await expect(header).toHaveText(
        'Recurring payment€48.00Example EnergyMonthly · Housing and utilities',
      );
      await expect(note).toHaveText('On 10 Jun');
      await header.hover();
      await expect(header).toHaveText(
        'Recurring paymentabout €79Example EnergyMonthly · Housing and utilities',
      );
      await expect(note).toHaveText('');
      await closeDetails(page);
    });

    test('a late bill with changing amounts states when it was due, what it usually costs and that its latest payment was higher', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await openSeries(page, 'Example Energy');
      await expect(properties(page)).toHaveText([
        'ExpectedSat 10 Oct · 5 days late',
        'Usually€79',
        'Latest payment€160.00 · higher than usual',
        'Per yearabout €942',
        'Payments6 since Apr 2026',
      ]);
      await expectPropertiesOnOneLine(page);
      await expect(detail(page).getByRole('heading', {name: 'Price history'})).toBeHidden();
      await expectNoHorizontalOverflow(page);
    });

    test('a salary that rose states its amount and lists its amount history', async ({page}) => {
      await page.goto('/upcoming');
      await openSeries(page, 'Example Employer');
      await expect(properties(page).filter({hasText: /^(Amount|Price)/})).toHaveText(
        'Amount€2,500.00',
      );
      await expect(detail(page).getByRole('region', {name: 'Amount history'})).toBeVisible();
      await closeDetails(page);
    });

    test('a subscription whose price changed lists each price with its change, a rise marked as a warning', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await page.getByRole('button', {name: /^Paid in October/}).click();
      await openSeries(page, 'Example Streaming');
      await expect(properties(page)).toHaveText([
        'Next paymentTue 3 Nov · in 19 days',
        'Price€14.99',
        'Per year€180',
        'Payments7 since Apr 2026',
      ]);
      const prices = detail(page)
        .getByRole('region', {name: 'Price history'})
        .getByRole('listitem');
      await expect(prices).toHaveText([
        'Since Aug 2026 · 3 payments€14.99+€2.00',
        'Jun 2026 to Jul 2026 · 2 payments€12.99−€1.00',
        'Apr 2026 to May 2026 · 2 payments€13.99',
      ]);
      await expect(prices.first().getByText('+€2.00')).toHaveClass(/text-warning/);
      await expect(prices.nth(1).getByText('−€1.00')).not.toHaveClass(/text-warning/);
      await expectPropertiesOnOneLine(page);
      await expectNoHorizontalOverflow(page);
      await closeDetails(page);
    });

    test('income charts its payments in the income colour, and inspecting one puts it in the headline', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await showView(page, 'All');
      await openSeries(page, 'Example Rentals');
      await expect(detail(page).locator('header')).toContainText('about +€2,200');
      await expect(chartBars(detail(page))).toHaveCount(3);
      const incomeFill = await themeColour(page, 'chart-in');
      await expect.poll(() => barFills(detail(page))).toEqual([incomeFill]);
      await inspectBar(page, chartBars(detail(page)).nth(1));
      await expect(detail(page).locator('header')).toHaveText(
        'Recurring payment+€2,600.00Example RentalsMonthly · Income',
      );
      await expect(paymentReadout(page)).toHaveText('On 20 Aug');
      await detail(page).locator('header').hover();
      await expect(detail(page).locator('header')).toContainText('about +€2,200');
      await closeDetails(page);
    });

    test('All hints at a price change, a higher latest payment and an amount that differs from the usual one', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await showView(page, 'All');
      await expect(row(page, 'Example Streaming')).toContainText('+€2.00 since Aug');
      await expect(row(page, 'Example Energy')).toContainText('Higher than usual');
      await expect(row(page, 'Example Gym')).toContainText('€26.00');
      await expect(row(page, 'Example Gym')).toContainText('€24.00 each');
    });

    test('All folds the ended series, whose details say it ended', async ({page}) => {
      await page.goto('/upcoming');
      await showView(page, 'All');
      await expect(row(page, 'Example Old Plan')).toBeHidden();
      await page.getByRole('button', {name: 'Show 1 ended'}).click();
      await expect(row(section(page, 'Ended'), 'Example Old Plan')).toContainText(
        'Monthly · last paid 3 Mar 2026',
      );
      await expectNoHorizontalOverflow(page);
      await openSeries(page, 'Example Old Plan');
      await expect(detail(page).locator('header')).toHaveText(
        'Recurring payment€30.00Example Old PlanMonthly · Services · Ended',
      );
      await expect(properties(page).first()).toHaveText('Latest paymentTue 3 Mar');
      await closeDetails(page);
    });

    test('a bill with one price states what it costs a year and lists no price history', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await showView(page, 'All');
      await openSeries(page, 'Example Gym');
      await expect(properties(page).filter({hasText: 'Per year'})).toHaveText('Per year€312');
      await expect(detail(page).getByRole('heading', {name: 'Price history'})).toBeHidden();
    });

    test('hiding a bill moves it under Hidden and out of the total', async ({page}) => {
      await page.goto('/upcoming');
      await showView(page, 'All');
      await page.getByRole('button', {name: 'Show 1 ended'}).click();
      await openSeries(page, 'Example Gym');
      await expect(hideSwitch(page)).not.toBeChecked();
      await hideSwitch(page).click();
      await expect(hideSwitch(page)).toBeChecked();
      const undo = toasts(page).getByRole('button', {name: 'Undo'});
      await expect(undo).toBeVisible();
      expect(await coveredByMessage(page)).toBe(0);
      await page.keyboard.press('F6');
      await page.keyboard.press('Tab');
      await page.keyboard.press('Tab');
      await expect(undo).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(toasts(page)).toHaveText('Counted as recurring again.');
      await expect(hideSwitch(page)).not.toBeChecked();
      await expect(hideSwitch(page)).toBeFocused();
      await hideSwitch(page).click();
      await expect(undo).toBeVisible();
      await hideSwitch(page).click();
      await expect(toasts(page)).toContainText('Counted as recurring again.');
      expect(await countAfterToasts(page, page.getByText('Hidden from recurring payments.'))).toBe(
        0,
      );
      await hideSwitch(page).click();
      await expect(hideSwitch(page)).toBeChecked();
      await closeDetails(page);
      await expect(figureOf(page)).toHaveText(
        'Monthly bills cost about€118.18Bills by category€1,418.16 a year',
      );
      await expect(row(page, 'Example Gym')).toHaveCount(1);
      await expect(row(section(page, 'Hidden'), 'Example Gym')).toBeVisible();
    });

    const hideGymAndReload = async (page: Page) => {
      await page.goto('/upcoming');
      await showView(page, 'All');
      await openSeries(page, 'Example Gym');
      await hideSwitch(page).click();
      await expect(page.getByText('Hidden from recurring payments.')).toBeVisible();
      await page.reload();
    };

    test('a hidden bill stays under Hidden after a reload, and opens from there', async ({
      page,
    }) => {
      await hideGymAndReload(page);
      await closeDetails(page);
      await page.getByRole('button', {name: 'Show 1 ended · 1 hidden'}).click();
      await row(section(page, 'Hidden'), 'Example Gym').getByRole('button').click();
      await expect(detail(page)).toContainText('Example Gym');
      await expect(hideSwitch(page)).toBeChecked();
    });

    test('showing a hidden bill counts it in the total again', async ({page}) => {
      await hideGymAndReload(page);
      await expect(hideSwitch(page)).toBeChecked();
      await hideSwitch(page).click();
      await expect(hideSwitch(page)).not.toBeChecked();
      await closeDetails(page);
      await expect(figureOf(page)).toHaveText(
        'Monthly bills cost about€144.18Bills by category€1,730.16 a year',
      );
    });
  });
}

const joinedHistory = () =>
  fetchedThrough(AS_OF, [
    ...payments(
      'Example Motion Ltd',
      'HEALTH',
      onDay(['2026-01', '2026-02', '2026-03'], 11).map((date) => [date, '-24.00']),
    ),
    ...payments(
      'Example Motion Exampletown',
      'HEALTH',
      onDay(['2026-07', '2026-08', '2026-09', '2026-10'], 12).map((date) => [date, '-25.00']),
    ),
    ...payments(
      'Example Streaming',
      'ENTERTAINMENT',
      onDay(['2026-07', '2026-08', '2026-09', '2026-10'], 3).map((date) => [date, '-14.99']),
    ),
  ]);

for (const viewport of [
  {width: 1280, height: 800},
  {width: 390, height: 844},
]) {
  test.describe(`a joined history at ${viewport.width}px`, () => {
    test.use({viewport});

    const joinedSwitch = (page: Page) =>
      detail(page).getByRole('switch', {name: 'Count Example Motion Ltd as the same payment'});
    const paymentsProperty = (page: Page) => properties(page).filter({hasText: /^Payments/});

    const openMotion = async (page: Page) => {
      await page.goto('/upcoming');
      await showView(page, 'All');
      await expect(row(page, 'Example Motion')).toHaveCount(1);
      await openSeries(page, 'Example Motion Exampletown');
    };

    test.beforeEach(async ({page, bankData}) => {
      await bankData(joinedHistory());
      await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
    });

    test('shows the payments of both merchants as one series, unlinks them, and Undo joins them again', async ({
      page,
    }) => {
      await openMotion(page);
      const joined = new URL(page.url()).searchParams.get('series')!;
      await expect(joinedSwitch(page)).toBeChecked();
      await expect(paymentsProperty(page)).toHaveText('Payments7 since Jan 2026');
      await expectNoHorizontalOverflow(page);

      await joinedSwitch(page).click();
      await expect(
        toasts(page).filter({hasText: 'Unlinked from Example Motion Ltd.'}),
      ).toBeVisible();
      await expect(page).toHaveURL(/[?&]series=[0-9a-f]{32}/);
      await expect(page).not.toHaveURL(new RegExp(`[?&]series=${joined}`));
      await expect(joinedSwitch(page)).not.toBeChecked();
      await expect(paymentsProperty(page)).toHaveText('Payments4 since Jul 2026');
      await expect(joinedSwitch(page)).toBeFocused();
      await expect(detail(page)).not.toHaveAttribute('aria-busy');
      await expect(row(page, 'Example Motion Exampletown')).toBeVisible();
      await page.getByRole('button', {name: 'Undo'}).click();
      await expect(page).toHaveURL(new RegExp(`[?&]series=${joined}`));
      await expect(joinedSwitch(page)).toBeChecked();
      await expect(paymentsProperty(page)).toHaveText('Payments7 since Jan 2026');
      await expect(row(page, 'Example Motion Exampletown')).toBeVisible();
      await expect(detail(page)).not.toHaveAttribute('aria-busy');
    });

    test('links an unlinked merchant again from its switch, and keeps the joined series after a reload', async ({
      page,
    }) => {
      const joined = await unlinkContinuation(page);
      await openMotion(page);
      await expect(page).not.toHaveURL(new RegExp(`[?&]series=${joined}`));
      await expect(joinedSwitch(page)).not.toBeChecked();
      await joinedSwitch(page).click();
      await expect(
        toasts(page).filter({hasText: 'Linked with Example Motion Ltd again.'}),
      ).toBeVisible();
      await expect(page).toHaveURL(new RegExp(`[?&]series=${joined}`));
      await expect(joinedSwitch(page)).toBeChecked();
      await expect(joinedSwitch(page)).toBeFocused();
      await expect(detail(page)).not.toHaveAttribute('aria-busy');

      await page.reload();
      await expect(joinedSwitch(page)).toBeChecked();
      await expect(paymentsProperty(page)).toHaveText('Payments7 since Jan 2026');
    });

    test('hides a joined series', async ({page}) => {
      await openMotion(page);
      await expect(joinedSwitch(page)).toBeChecked();
      await hideSwitch(page).click();
      await expect(hideSwitch(page)).toBeChecked();
    });
  });
}

async function unlinkContinuation(page: Page) {
  const lists = await page.request.get(`${API_URL}/recurring-series?asOf=${AS_OF}`, {
    headers: APP_ORIGIN_HEADERS,
  });
  expect(lists.status()).toBe(200);
  const {expenses} = (await lists.json()) as ScopedRecurringSeriesLists;
  const {key} = expenses.series.find(({continuation}) => continuation?.linked)!;
  const unlinked = await page.request.patch(`${API_URL}/recurring-series/${key}/continuation`, {
    data: {linked: false} satisfies RecurringContinuationUpdate,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(unlinked.ok()).toBe(true);
  return key;
}

const gym = () =>
  fetchedThrough(
    AS_OF,
    payments(
      'Example Gym',
      'HEALTH',
      onDay(SIX_MONTHS, 20).map((date) => [date, '-30.00']),
    ),
  );

test('shows a series hidden at once, then shown again when hiding could not be saved', async ({
  page,
  bankData,
}) => {
  await bankData(gym());
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  const release = await holdRequests(page, '**/recurring-series/*/hidden', {
    then: (route) => fulfillError(route, 404, 'Recurring payment not found.'),
  });
  await page.goto('/upcoming');
  await openSeries(page, 'Example Gym');
  const hide = hideSwitch(page);
  await hide.click();
  try {
    await expect(hide).toBeChecked();
    await expect(detail(page)).toHaveAttribute('aria-busy', 'true');
  } finally {
    release();
  }
  const failed = page.getByText("Couldn't hide this recurring payment. Try again.");
  await expect(failed).toBeVisible();
  expect(await countAfterToasts(page, failed)).toBe(1);
  await expect(hide).not.toBeChecked();
  await expect(hide).toBeEnabled();
});

test('when the session ends, its messages go and only the expiry is told', async ({
  page,
  bankData,
}) => {
  await bankData(gym());
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming');
  await showView(page, 'All');
  await openSeries(page, 'Example Gym');
  await hideSwitch(page).click();
  await expect(toasts(page).getByRole('button', {name: 'Undo'})).toBeVisible();
  await page.context().clearCookies();
  await hideSwitch(page).click();
  await expect(page).toHaveURL('/login');
  await expect(toasts(page)).toContainText('Your session has expired');
  await toasts(page).getByRole('button', {name: 'Close'}).click();
  expect(await countAfterToasts(page, page.getByRole('button', {name: 'Undo'}))).toBe(0);
  await expect(toasts(page)).toBeHidden();
});

test('hiding a series keeps its loaded payments without reading them again', async ({
  page,
  bankData,
}) => {
  await bankData(gym());
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  const paymentReads: string[] = [];
  page.on('request', (request) => paymentReads.push(request.url()));
  const seriesReads = () =>
    paymentReads.filter((url) => url.includes('filter%5BrecurringSeriesKey%5D'));
  await page.goto('/upcoming');
  await openSeries(page, 'Example Gym');
  await expect.poll(() => seriesReads().length).toBe(1);
  await hideSwitch(page).click();
  await expect(page.getByText('Hidden from recurring payments.')).toBeVisible();
  await expect(hideSwitch(page)).toBeChecked();
  expect(seriesReads()).toHaveLength(1);
});

for (const locale of ['en-GB', 'de-DE']) {
  test.describe(`in ${locale}`, () => {
    test.use({locale});

    test('keeps every property on one line on a phone', async ({page, bankData}) => {
      const amounts = ['1648.00', '11694.00', '4200.50', '9870.25', '2333.00'];
      await bankData(
        fetchedThrough(
          '2026-09-28',
          payments(
            'Example Insurance',
            'INSURANCE',
            Array.from({length: 120}, (_, index) => [
              new Date(Date.UTC(2016, 8 + index, 23)).toISOString().slice(0, 10),
              `-${amounts[index % amounts.length]}`,
            ]),
          ),
          {currency: 'CHF'},
        ),
      );
      await page.setViewportSize({width: 375, height: 700});
      await page.clock.setFixedTime(new Date('2026-09-28T10:00:00Z'));
      await page.goto('/upcoming');
      await openSeries(page, 'Example Insurance');
      await expect(properties(page).first()).toHaveText('ExpectedWed 23 Sep · 5 days late');
      await expectPropertiesOnOneLine(page);
      await expectNoHorizontalOverflow(page);
    });
  });
}
