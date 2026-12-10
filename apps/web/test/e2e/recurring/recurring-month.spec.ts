import type {RecurringSeriesLists} from '@wisp/contracts';

import {RECURRING_USER_AUTH_FILE} from '../../constants/auth.constants';
import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {boxOf, expectNoHorizontalOverflow, pageScroller} from '../../utils/layout';
import {chartBars, inspectBar, panelChart} from '../../utils/panel-chart';
import {closeDetails, detail, figureOf, row, section, showView} from '../../utils/recurring';

// The owner seeded with this month's payments (apps/api/scripts/seed-data/seed-recurring-data.ts); only this flow reads
// it, and it puts back what it hides.
test.use({storageState: RECURRING_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

const AS_OF = '2026-10-15';
const ENERGY = {name: 'Example Energy'};
const GYM = {name: 'Example Gym'};
const INTERNET = {name: 'Example Internet'};

test.beforeEach(async ({page}) => {
  // A retry starts from the seed: a series an earlier attempt hid is counted again.
  const lists = (await (
    await page.request.get(`${API_URL}/recurring-series?asOf=${AS_OF}`)
  ).json()) as RecurringSeriesLists;
  for (const {key} of lists.expenses.series.filter(({hidden}) => hidden)) {
    const shown = await page.request.patch(`${API_URL}/recurring-series/${key}/hidden`, {
      data: {hidden: false},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(shown.status()).toBe(204);
  }
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
});

for (const viewport of [
  {width: 1280, height: 800},
  {width: 390, height: 844},
]) {
  const wide = viewport.width >= 1024;

  test(`shows what is left to pay this month by day, then next month, opens a bill at its address and hides it with undo at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/recurring');

    await expect(page.getByRole('radio', {name: 'This month'})).toBeChecked();
    await expect(figureOf(page)).toHaveText(
      'Left to pay in October€117.00€29.99 paid of €146.99 · +€2,500.00 income to come',
    );

    const strip = page.getByRole('group', {name: 'Days this month'});
    await expect(strip.getByRole('button')).toHaveCount(31);
    await expect(strip.getByTestId('recurring-day-2026-10-03')).toHaveAttribute(
      'data-kind',
      'paid',
    );
    await expect(strip.getByTestId('recurring-day-2026-10-12')).toHaveAttribute(
      'data-kind',
      'late',
    );
    await expect(strip.getByTestId('recurring-day-2026-10-20')).toHaveAttribute(
      'data-kind',
      'coming',
    );
    await expect(strip.getByTestId('recurring-day-2026-10-01')).toBeDisabled();
    // At rest the chart's title line names how days are drawn; pointing at a day puts its payments there and its
    // amount in the headline, and nothing under the headline moves.
    const chart = page.getByTestId('recurring-chart');
    const readout = chart.getByTestId('chart-readout');
    await expect(chart.getByRole('heading', {name: 'Days this month'})).toBeVisible();
    await expect(chart.getByText('Paid', {exact: true})).toBeVisible();
    await expect(chart.getByText('Coming', {exact: true})).toBeVisible();
    await expect(chart.getByText('Late', {exact: true})).toBeVisible();
    const [stripTop, listTop] = await Promise.all([
      boxOf(strip),
      boxOf(page.locator('main section[aria-label] h2').first()),
    ]);
    await strip.getByTestId('recurring-day-2026-10-20').hover();
    await expect(readout).toHaveText('Tue 20 Oct · Example Internet · €40.00');
    await expect(chart.getByText('Coming', {exact: true})).toBeHidden();
    await expect(figureOf(page)).toHaveText(
      'Left to pay in October€40.00€29.99 paid of €146.99 · +€2,500.00 income to come',
    );
    expect((await boxOf(strip)).y).toBe(stripTop.y);
    expect((await boxOf(page.locator('main section[aria-label] h2').first())).y).toBe(listTop.y);
    await page.getByRole('heading', {name: 'Recurring', level: 1}).hover();
    await expect(readout).toHaveText('');
    await expect(figureOf(page)).toContainText('Left to pay in October€117.00');

    // Late comes first, then the month by day, then Paid folded, then next month in full.
    await expect(
      page.locator('main section[aria-label] h2, main section[aria-label] > button'),
    ).toHaveText([
      /^Late/,
      /^Tuesday 20 October/,
      /^Sunday 25 October/,
      /^Paid in October/,
      /^November/,
    ]);
    await expect(section(page, 'Late')).toContainText('Late-€77.00');
    await expect(row(section(page, 'Late'), ENERGY)).toContainText('Expected 12 Oct · 3 days late');
    await expect(row(section(page, 'Late'), ENERGY)).toContainText('about €77');
    await expect(row(section(page, 'Tuesday 20 October'), INTERNET)).toContainText('€40.00');
    await expect(section(page, 'Sunday 25 October')).toContainText('+€2,500.00');
    const paidFold = page.getByRole('button', {name: /^Paid in October/});
    await expect(paidFold).toHaveAttribute('aria-expanded', 'false');
    await expect(row(page, GYM).filter({hasText: 'Paid 3 Oct'})).toBeHidden();
    const november = section(page, 'November');
    await expect(november).toContainText('November-€236.99 · +€2,500.00');
    await expect(row(november, INTERNET)).toContainText('Monthly · 20 Nov');
    await expect(row(november, GYM)).toContainText('€29.99');
    await expect(row(november, {name: 'Example Insurer'})).toContainText('Quarterly · 25 Nov');
    await expectNoHorizontalOverflow(page);

    // A bar lands on its day; a paid day opens Paid.
    await strip.getByTestId('recurring-day-2026-10-20').click();
    // The page scrolls toward the day, as far as the page is long.
    await expect
      .poll(() => pageScroller(page).evaluate((element) => element.scrollTop))
      .toBeGreaterThan(0);
    await expect(section(page, 'Tuesday 20 October')).toBeInViewport();
    await pageScroller(page).evaluate((element) => element.scrollTo(0, 0));
    await strip.getByTestId('recurring-day-2026-10-03').click();
    await expect(paidFold).toHaveAttribute('aria-expanded', 'true');
    await expect(row(section(page, 'Paid in October'), GYM)).toContainText('Paid 3 Oct');
    await expect(section(page, 'Paid in October')).toBeInViewport();

    await row(section(page, 'Late'), ENERGY).getByRole('button').click();
    await expect(page).toHaveURL(/[?&]series=[0-9a-f]{32}/);
    await expect(detail(page)).toContainText('Example Energy');
    await expect(page.getByRole('dialog')).toHaveCount(wide ? 0 : 1);
    await expect(detail(page).locator('dl > div').first()).toHaveText(
      'ExpectedMon 12 Oct · 3 days late',
    );
    await expect(detail(page).locator('dl > div').nth(1)).toHaveText('Usually€77');
    await page.reload();
    await expect(detail(page)).toContainText('Example Energy');

    await detail(page).getByRole('switch', {name: 'Hide from recurring bills and totals'}).click();
    await expect(page.getByText('Hidden from recurring payments.')).toBeVisible();
    await closeDetails(page);
    await expect(figureOf(page)).toContainText('Left to pay in October€40.00');
    await expect(section(page, 'Late')).toBeHidden();
    await expect(page.getByRole('button', {name: 'Show 1 hidden'})).toBeVisible();
    await page.getByRole('button', {name: 'Undo'}).click();
    await expect(row(section(page, 'Late'), ENERGY)).toBeVisible();
    await expect(figureOf(page)).toContainText('Left to pay in October€117.00');
  });

  test(`shows what bills cost by category and over the next 12 months with income last, and the late count leads back to Late at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/recurring');
    // Both views share one chart's room, so switching leaves the list where it starts.
    const listTop = async () =>
      (await boxOf(page.locator('main section[aria-label] h2').first())).y;
    const monthTop = await listTop();
    await showView(page, 'All');
    expect(Math.abs((await listTop()) - monthTop)).toBeLessThanOrEqual(1);

    await expect(figureOf(page)).toHaveText('Bills cost about€176.99a month, €2,123.88 a year');
    // The next twelve months' bills from this one, the quarterly insurance every third month from November.
    const chart = page.getByTestId('recurring-chart');
    await expect(chart.getByRole('heading', {name: 'Next 12 months'})).toBeVisible();
    await expect(
      chart.getByRole('list', {name: 'Bills per month'}).getByRole('listitem'),
    ).toHaveText([
      'October 2026: €147, 3 bills',
      'November 2026: €237, 4 bills',
      'December 2026: €147, 3 bills',
      'January 2027: €147, 3 bills',
      'February 2027: €237, 4 bills',
      'March 2027: €147, 3 bills',
      'April 2027: €147, 3 bills',
      'May 2027: €237, 4 bills',
      'June 2027: €147, 3 bills',
      'July 2027: €147, 3 bills',
      'August 2027: €237, 4 bills',
      'September 2027: €147, 3 bills',
    ]);
    // Inspecting a month puts it on the title line and its amount in the headline; only those change.
    const chartTop = (await boxOf(panelChart(chart).locator('svg.recharts-surface'))).y;
    await inspectBar(page, chartBars(chart).nth(1));
    await expect(chart.getByTestId('chart-readout')).toHaveText('Nov 2026 · €237 · 4 bills');
    await expect(figureOf(page)).toHaveText('Bills cost about€237a month, €2,123.88 a year');
    expect((await boxOf(panelChart(chart).locator('svg.recharts-surface'))).y).toBe(chartTop);
    await page.getByRole('heading', {name: 'Recurring', level: 1}).hover();
    await expect(figureOf(page)).toHaveText('Bills cost about€176.99a month, €2,123.88 a year');
    await expect(page.locator('main section[aria-label] h2')).toHaveText([
      'Housing and utilities',
      'Services',
      'Insurance',
      'Health and fitness',
      'Income',
    ]);
    await expect(section(page, 'Insurance')).toContainText('€30.00 a month');
    await expect(row(section(page, 'Insurance'), {name: 'Example Insurer'})).toContainText(
      '€90.00 each',
    );
    await expect(section(page, 'Income')).toContainText('+€2,500.00 a month');
    await expectNoHorizontalOverflow(page);

    // The view is kept for the session.
    await page.reload();
    await expect(page.getByRole('radio', {name: 'All'})).toBeChecked();

    await page.getByRole('button', {name: '1 late', exact: true}).click();
    await expect(page.getByRole('radio', {name: 'This month'})).toBeChecked();
    await expect(section(page, 'Late')).toBeInViewport();
  });
}
