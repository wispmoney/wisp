import type {Locator, Page} from '@playwright/test';
import type {RecurringContinuationUpdate, ScopedRecurringSeriesLists} from '@wisp/contracts';

import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {mockRecurringPage, worstCaseRecurring} from '../../data/recurring.data';
import {API_URL, APP_ORIGIN_HEADERS, expect, test, transactionDetails} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {
  allRecurring,
  amount,
  backToAll,
  cancelSwitch,
  closeDetails,
  costOf,
  detail,
  doneThisMonth,
  expectPropertiesOnOneLine,
  hideSwitch,
  openListedSeries,
  openSeries,
  paymentChart,
  paymentReadout,
  properties,
  row,
  section,
  showAllRecurring,
  viewTab,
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

const valueTicks = (page: Page) =>
  detail(page).locator('[data-chart-axis] > span').filter({visible: true, hasText: /^€/});
const bars = (page: Page) => paymentChart(page).locator('[data-bar]');

const placesOf = (...rows: Locator[]) => Promise.all(rows.map(boxOf));

async function pressBar(page: Page, index: number) {
  await animationsSettled(detail(page));
  const box = await boxOf(bars(page).nth(index));
  await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
}

async function openTable(page: Page, payments: number) {
  await detail(page).getByRole('button', {name: 'Payment by payment'}).click();
  return page.getByRole('table', {name: `Last ${payments} payments`}).getByRole('row');
}

for (const viewport of [
  {width: 1280, height: 800},
  {width: 390, height: 844},
]) {
  const wide = viewport.width >= 1000;

  test.describe(`bills paid and still due at ${viewport.width}px`, () => {
    test.use({viewport});

    test.beforeEach(async ({page, bankData}) => {
      await bankData(bills());
      await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
    });

    test('lists late bills, the next 30 days by day, the paid ones and yearly bills ahead, from one read', async ({
      page,
    }) => {
      const listReads: string[] = [];
      page.on('request', (request) => listReads.push(request.url()));
      await page.goto('/upcoming');

      await expect(page.getByRole('heading', {name: 'Upcoming', level: 1})).toBeVisible();
      await expect(doneThisMonth(page)).toHaveText('Paid in October€38.99');
      expect(listReads.filter((url) => url.includes('/recurring-series?'))).toHaveLength(1);

      await expect(section(page, 'Late')).toContainText('€78.50');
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
      await expect(row(page, 'Example Streaming').filter({hasText: 'Paid 3 Oct'})).toContainText(
        '€14.99',
      );
      const paidRow = row(page, 'Example Gym').filter({hasText: 'Paid 2 Oct'});
      await expect(paidRow).toContainText('€24.00');
      await page.getByRole('button', {name: 'Later', exact: true}).click();
      const insurance = row(section(page, 'March 2027'), 'Example Insurance');
      await expect(insurance).toContainText('Yearly · 10 Mar');
      await expect(insurance).toContainText('€10.00 a month');
      await expectNoHorizontalOverflow(page);

      await page.getByRole('tab', {name: 'Income'}).click();
      await expect(section(page, 'Tuesday 20 October')).toContainText('+€2,200');
      await expect(section(page, 'Sunday 25 October')).toContainText('+€2,500.00');
    });

    test('a late bill opens its details at its address', async ({page}) => {
      await page.goto('/upcoming');
      await row(section(page, 'Late'), 'Example Energy').getByRole('button').first().click();
      await expect(page).toHaveURL(/[?&]series=[0-9a-f]{32}/);
      await expect(page.getByRole('dialog')).toHaveCount(wide ? 0 : 1);
      await closeDetails(page);
    });

    test('a late bill charts its last payments, and pointing at a bar or pressing it shows that payment', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await row(section(page, 'Late'), 'Example Energy').getByRole('button').first().click();
      await expect(detail(page)).toContainText('Example EnergyMonthly · Housing and utilities');
      await expect(amount(page)).toHaveText('about €79');
      const chart = paymentChart(page);
      await expect(chart).toHaveAccessibleName(
        '6 payments from 10 Apr to 10 Sep, between €48.00 and €160.00. The dashed line marks the usual amount, €79.',
      );
      await expect(valueTicks(page)).toHaveText([
        '€0',
        '€30',
        '€60',
        '€90',
        '€120',
        '€150',
        '€180',
      ]);
      await expect(bars(page)).toHaveCount(6);
      await expect(bars(page).first()).toHaveAttribute('data-tone', 'out');
      await expect(chart.getByTestId('usual-line')).toHaveCount(1);
      await expect(paymentReadout(page)).toHaveText('10 Sep 2026 €160.00');

      await animationsSettled(detail(page));
      const {x, y} = await boxOf(bars(page).nth(2));
      await page.mouse.move(x + 1, y + 1);
      await expect(amount(page)).toHaveText('€48.00');
      await amount(page).hover();
      await expect(amount(page)).toHaveText('about €79');

      await pressBar(page, 2);
      await expectLoaded(detail(page));
      const chartPlace = await placesOf(chart);
      await expect(amount(page)).toHaveText('€48.00');
      await expect(paymentReadout(page)).toHaveText('10 Jun 2026 €48.00');
      await expect(chart).toHaveAttribute(
        'aria-valuetext',
        '10 Jun 2026, Paid €48.00, Usually €78.50',
      );
      await chart.press('End');
      await expect(amount(page)).toHaveText('€160.00');
      expect(layoutShifts(chartPlace, await placesOf(chart))).toEqual([]);

      const table = await openTable(page, 6);
      await expect(table).toHaveText([
        'DatePaid',
        '10 Sep 2026€160.00',
        '10 Aug 2026€77.00',
        '10 Jul 2026€80.00',
        '10 Jun 2026€48.00',
        '10 May 2026€95.00',
        '10 Apr 2026€61.00',
        'Usually€78.50',
      ]);
      await page.getByRole('button', {name: 'Back', exact: true}).click();
      await pressBar(page, 2);
      await expect(amount(page)).toHaveText('€48.00');
      await chart.press('Escape');
      await expect(detail(page)).toBeHidden();
      await expect(row(section(page, 'Late'), 'Example Energy')).toBeVisible();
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

    test('a salary that rose states its amount, lists its amount history and speaks of transactions', async ({
      page,
    }) => {
      await page.goto('/upcoming?kind=income');
      await openSeries(page, 'Example Employer');
      await expect(properties(page).first()).toHaveText(/^Next expected/);
      await expect(properties(page).nth(1)).toHaveText('Amount€2,500.00');
      await expect(properties(page).last()).toHaveText(/^Transactions\d+ since/);
      await expect(detail(page).getByRole('heading', {name: 'Amount history'})).toBeVisible();
      await expect(detail(page).getByRole('list', {name: /^Transactions from /})).toBeVisible();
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
      const prices = detail(page).locator('[data-price-history] dl');
      await expect(prices).toHaveText([
        'Since Aug 20263 payments€14.99+€2.00',
        'Jun 2026 to Jul 20262 payments€12.99−€1.00',
        'Apr 2026 to May 20262 payments€13.99',
      ]);
      await expect(prices.first().getByText('+€2.00')).toHaveClass(/text-negative/);
      await expect(prices.nth(1).getByText('−€1.00')).toHaveClass(/text-ink-quiet/);
      await expectPropertiesOnOneLine(page);
      await expectNoHorizontalOverflow(page);
      await closeDetails(page);
    });

    test('income charts its payments as received, and pressing one puts it in the headline', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await showAllRecurring(page);
      await openListedSeries(page, 'Example Rentals');
      await expect(amount(page)).toHaveText('about +€2,200');
      await expect(cancelSwitch(page)).toHaveCount(0);
      await expect(bars(page)).toHaveCount(3);
      await expect(bars(page).first()).toHaveAttribute('data-tone', 'in');
      await pressBar(page, 1);
      await expect(amount(page)).toHaveText('+€2,600.00');
      await expect(paymentReadout(page)).toHaveText('20 Aug 2026 €2,600.00');
      await expect((await openTable(page, 3)).first()).toHaveText('DateReceived');
    });

    test('All hints at a price change, a higher latest payment and an amount that differs from the usual one', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await showAllRecurring(page);
      const listed = (name: string) => row(allRecurring(page), name);
      await expect(listed('Example Streaming')).toContainText('+€2.00 since Aug');
      await expect(listed('Example Energy')).toContainText('Higher than usual');
      await expect(listed('Example Gym')).toContainText('€26.00');
      await expect(listed('Example Gym')).toContainText('€24.00 each');
    });

    test('All folds the ended series, whose details say it ended', async ({page}) => {
      await page.goto('/upcoming');
      await showAllRecurring(page);
      await expect(row(allRecurring(page), 'Example Old Plan')).toBeHidden();
      await page.getByRole('button', {name: '1 ended'}).click();
      await expect(row(allRecurring(page), 'Example Old Plan')).toContainText(
        'Monthly · last paid 3 Mar',
      );
      await expectNoHorizontalOverflow(page);
      await openListedSeries(page, 'Example Old Plan');
      await expect(detail(page)).toContainText('Example Old PlanMonthly · Services · Ended€30.00');
      await expect(properties(page).first()).toHaveText('Latest paymentTue 3 Mar');
      await closeDetails(page);
    });

    test('a bill in another currency lists its payments with their amount in the main currency', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await openSeries(page, 'Example App Store');
      const listed = detail(page).getByRole('list', {name: 'Payments to Example App Store'});
      await expect(listed.getByRole('listitem').first()).toContainText('-$9.99');
      await expect(listed.getByRole('listitem').first()).toContainText('-€9.19');
    });

    test('a bill with one price states what it costs a year and lists no price history', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await showAllRecurring(page);
      await openListedSeries(page, 'Example Gym');
      await expect(properties(page).filter({hasText: 'Per year'})).toHaveText('Per year€312');
      await expect(detail(page).getByRole('heading', {name: 'Price history'})).toBeHidden();
    });

    test('hiding a bill moves it from All to Hidden, out of the totals here and on the page behind, and Undo brings it back after closing', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await showAllRecurring(page);
      await expect(row(allRecurring(page), 'Example Gym')).toBeVisible();
      await openListedSeries(page, 'Example Gym');
      await expect(hideSwitch(page)).not.toBeChecked();
      await hideSwitch(page).click();
      await expect(hideSwitch(page)).toBeChecked();
      await backToAll(page);
      await expect(costOf(page)).toHaveText('Monthly bills cost about€118.18€1,418.16 a year');
      await expect(row(allRecurring(page), 'Example Gym')).toHaveCount(0);
      await viewTab(page, 'Hidden').click();
      await expect(row(allRecurring(page), 'Example Gym')).toContainText('last paid 2 Oct');
      await allRecurring(page).getByRole('button', {name: 'Close', exact: true}).click();
      await expect(allRecurring(page)).toBeHidden();
      await expect(row(page, 'Example Gym')).toHaveCount(0);
      await toasts(page).getByRole('button', {name: 'Undo'}).click();
      await expect(row(page, 'Example Gym').first()).toBeVisible();
      await showAllRecurring(page);
      await expect(costOf(page)).toHaveText('Monthly bills cost about€144.18€1,730.16 a year');
    });

    const hideGymAndReload = async (page: Page) => {
      await page.goto('/upcoming');
      await showAllRecurring(page);
      await openListedSeries(page, 'Example Gym');
      await hideSwitch(page).click();
      await expect(hideSwitch(page)).toHaveAccessibleDescription(/^It goes on/);
      await expect(hideSwitch(page)).toBeChecked();
      await page.reload();
    };

    test('a hidden bill stays under Hidden after a reload, and opens from there', async ({
      page,
    }) => {
      await hideGymAndReload(page);
      await backToAll(page);
      await viewTab(page, 'Hidden').click();
      await expect(page).toHaveURL(/view=hidden/);
      await page.reload();
      await openListedSeries(page, 'Example Gym');
      await expect(hideSwitch(page)).toBeChecked();
    });

    test('showing a hidden bill counts it in the total again', async ({page}) => {
      await hideGymAndReload(page);
      await expect(hideSwitch(page)).toBeChecked();
      await hideSwitch(page).click();
      await expect(hideSwitch(page)).not.toBeChecked();
      await backToAll(page);
      await expect(costOf(page)).toHaveText('Monthly bills cost about€144.18€1,730.16 a year');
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

const undoUnlinkingBeside = async (page: Page) => {
  await expect(toasts(page)).toContainText('Kept apart from Example Motion Ltd');
  await toasts(page).getByRole('button', {name: 'Undo'}).click();
};

for (const {undoUnlinking, ...viewport} of [
  {width: 1280, height: 800, undoUnlinking: undoUnlinkingBeside},
  {
    width: 390,
    height: 844,
    undoUnlinking: async (page: Page) => {
      await closeDetails(page);
      await undoUnlinkingBeside(page);
      await openSeries(page, 'Example Motion Exampletown');
    },
  },
]) {
  test.describe(`a joined history at ${viewport.width}px`, () => {
    test.use({viewport});

    const joinedSwitch = (page: Page) =>
      detail(page).getByRole('switch', {name: 'Count Example Motion Ltd as the same payment'});
    const paymentsProperty = (page: Page) => properties(page).filter({hasText: /^Payments/});

    const openMotion = async (page: Page) => {
      await page.goto('/upcoming');
      await showAllRecurring(page);
      await expect(row(allRecurring(page), 'Example Motion')).toHaveCount(1);
      await openListedSeries(page, 'Example Motion Exampletown');
    };

    test.beforeEach(async ({page, bankData}) => {
      await bankData(joinedHistory());
      await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
    });

    test('shows the payments of both merchants as one series, unlinks them, and Undo joins them again', async ({
      page,
    }) => {
      await openMotion(page);
      const joined = new URL(page.url()).searchParams.get('open')!.replace('recurring.', '');
      await expect(joinedSwitch(page)).toBeChecked();
      await expect(paymentsProperty(page)).toHaveText('Payments7 since Jan 2026');
      await expectNoHorizontalOverflow(page);

      await joinedSwitch(page).click();
      await expect(page).toHaveURL(/[?&]open=recurring\.[0-9a-f]{32}/);
      await expect(page).not.toHaveURL(new RegExp(`[?&](series=|open=recurring\\.)${joined}`));
      await expect(joinedSwitch(page)).not.toBeChecked();
      await expect(paymentsProperty(page)).toHaveText('Payments4 since Jul 2026');
      await expect(joinedSwitch(page)).toBeFocused();
      await expect(row(page, 'Example Motion Exampletown')).toHaveCount(1);
      await undoUnlinking(page);
      await expect(page).toHaveURL(new RegExp(`[?&](series=|open=recurring\\.)${joined}`));
      await expect(joinedSwitch(page)).toBeChecked();
      await expect(paymentsProperty(page)).toHaveText('Payments7 since Jan 2026');
    });

    test('links an unlinked merchant again from its switch, and keeps the joined series after a reload', async ({
      page,
    }) => {
      const joined = await unlinkContinuation(page);
      await openMotion(page);
      await expect(page).not.toHaveURL(new RegExp(`[?&](series=|open=recurring\\.)${joined}`));
      await expect(joinedSwitch(page)).not.toBeChecked();
      await joinedSwitch(page).click();
      await expect(page).toHaveURL(new RegExp(`[?&](series=|open=recurring\\.)${joined}`));
      await expect(joinedSwitch(page)).toBeChecked();
      await expect(joinedSwitch(page)).toBeFocused();

      await page.reload();
      await expect(joinedSwitch(page)).toBeChecked();
      await expect(paymentsProperty(page)).toHaveText('Payments7 since Jan 2026');
    });

    test('Undo takes a cancellation back after the earlier history was unlinked', async ({
      page,
    }) => {
      await openMotion(page);
      await cancelSwitch(page).click();
      await expect(cancelSwitch(page)).toHaveAccessibleDescription(/^It has ended/);
      await joinedSwitch(page).click();
      await expect(joinedSwitch(page)).not.toBeChecked();
      await expect(cancelSwitch(page)).toBeChecked();
      await closeDetails(page);
      await expect(toasts(page)).toContainText('Kept apart from Example Motion Ltd');
      await toasts(page).getByRole('button', {name: 'Close'}).click();
      await expect(toasts(page)).toContainText('is marked as cancelled');
      await toasts(page).getByRole('button', {name: 'Undo'}).click();
      await expect(toasts(page)).toContainText('is no longer marked as cancelled');
      await openSeries(page, 'Example Motion Exampletown');
      await expect(cancelSwitch(page)).not.toBeChecked();
      await expect(properties(page).first()).toHaveText('Next paymentThu 12 Nov · in 28 days');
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

for (const width of [320, 1280]) {
  test(`at ${width}px a switch says it is saving, goes back with the reason in its own row when that failed, and works on the next press`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 800});
    await bankData(gym());
    await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
    await page.goto('/upcoming');
    await openSeries(page, 'Example Gym');
    const hide = hideSwitch(page);
    await atLargeText(page, async () => {
      const release = await holdRequests(page, '**/recurring-series/*/hidden', {
        then: (route) => fulfillError(route, 404, 'Recurring payment not found.'),
      });
      await expectLoaded(detail(page));
      await animationsSettled(detail(page));
      await hide.focus();
      const places = () => placesOf(hide, cancelSwitch(page));
      const before = await places();
      try {
        await page.keyboard.press('Space');
        await expect(hide).toBeChecked();
        await expect(hide).toHaveAccessibleDescription('Saving…');
        await expect(hide).toHaveAttribute('aria-disabled', 'true');
        await expect(cancelSwitch(page)).toBeDisabled();
        await expect(hide).toBeFocused();
        expect(layoutShifts(before, await places())).toEqual([]);
        await page.keyboard.press('Space');
        await expect(hide).toBeChecked();
      } finally {
        release();
      }
      expect(release.held).toHaveLength(1);
      await expect(hide).not.toBeChecked();
      await expect(hide).toHaveAccessibleDescription(/Couldn't hide it\. Try again\.$/);
      await expect(hide.getByText("Couldn't hide it. Try again.")).toBeInViewport();
      await expect(hide).toBeFocused();
      expect(layoutShifts(before, await places())).toEqual([]);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      await cancelSwitch(page).click();
      await expect(cancelSwitch(page)).toBeChecked();
      await expect(hide).toBeEnabled();
      await expectNoHorizontalOverflow(page);
    });
    await detail(page)
      .getByRole('list', {name: 'Payments to Example Gym'})
      .getByRole('link')
      .first()
      .click();
    await transactionDetails(page).back.click();
    await expect(hide).toHaveAccessibleDescription(/Couldn't hide it/);

    await page.unroute('**/recurring-series/*/hidden');
    await hide.click();
    await expect(hide).toBeChecked();
    await expect(hide).toHaveAccessibleDescription(
      "It goes on, but isn't listed or counted in Upcoming",
    );
    await closeDetails(page);
    await expect(page.getByText('Hidden from recurring')).toBeVisible();
  });
}

test('beside the panel, a saved switch is told at once, and Undo turns it back with the panel open', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1280, height: 800});
  await bankData(gym());
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming');
  await openSeries(page, 'Example Gym');
  await hideSwitch(page).click();
  await expect(toasts(page)).toContainText('Hidden from recurring');
  await toasts(page).getByRole('button', {name: 'Undo'}).click();
  await expect(toasts(page)).toHaveText('Shown in recurring again');
  await expect(hideSwitch(page)).not.toBeChecked();
});

test('over a phone’s list, a saved switch is told once its sheet has closed', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await bankData(gym());
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming');
  await openSeries(page, 'Example Gym');
  await hideSwitch(page).click();
  await expect(hideSwitch(page)).toHaveAccessibleDescription(/^It goes on/);
  const message = page.getByText('Hidden from recurring').filter({visible: true});
  expect(await countAfterToasts(page, message)).toBe(0);
  await closeDetails(page);
  await expect(message).toBeVisible();
});

test('offline, the switches are off and say why', async ({page, context, bankData}) => {
  await bankData(gym());
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming');
  await openSeries(page, 'Example Gym');
  await expectLoaded(detail(page));
  await animationsSettled(detail(page));
  const before = await placesOf(cancelSwitch(page));
  await context.setOffline(true);
  for (const control of [hideSwitch(page), cancelSwitch(page)]) {
    await expect(control).toBeDisabled();
    await expect(control).toHaveAccessibleDescription('Offline\u00a0· Connect to change this');
  }
  expect(layoutShifts(before, await placesOf(cancelSwitch(page)))).toEqual([]);
  await context.setOffline(false);
  await expect(hideSwitch(page)).toBeEnabled();
});

test('when the session ends, its messages go and only the expiry is told', async ({
  page,
  bankData,
}) => {
  await bankData(gym());
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
  await page.goto('/upcoming');
  await showAllRecurring(page);
  await openListedSeries(page, 'Example Gym');
  await hideSwitch(page).click();
  await expect(toasts(page).getByRole('button', {name: 'Undo'})).toBeVisible();
  await page.context().clearCookies();
  await hideSwitch(page).click();
  await expect(page).toHaveURL('/login');
  await expect(toasts(page)).toContainText('You were logged out');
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
  await expect(page.getByText('Hidden from recurring')).toBeVisible();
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

test.describe('a bill waiting for its bank', () => {
  test.use({storageState: {cookies: [], origins: []}});

  for (const width of [320, 390, 1000])
    test(`at ${width}px with 150% text, the facts of a bill waiting for its bank stay where their grey lines were`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
      await mockRecurringPage(page, worstCaseRecurring(), 'Example Bank');
      const release = await holdRequests(page, '**/bank-connections/coverage?**');
      await page.goto('/upcoming');
      await atLargeText(page, async () => {
        await row(page, 'ExampleWasserversorgungs').first().getByRole('button').click();
        const labels = detail(page)
          .getByRole('status', {name: 'Loading details'})
          .locator('dl dt')
          .filter({visible: true});
        const tops = (all: Locator) =>
          all.evaluateAll((every) => every.map((one) => one.getBoundingClientRect().top));
        let waiting;
        try {
          await expect(labels.first()).toBeAttached();
          await animationsSettled(detail(page));
          waiting = await tops(labels);
        } finally {
          release();
        }
        await expect(cancelSwitch(page)).toBeVisible();
        const shown = await tops(properties(page).locator('dt'));
        expect(layoutShifts(waiting, shown)).toEqual([]);
      });
    });
});
