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

    const strip = page.getByTestId('recurring-day-strip');
    await expect(strip.locator('[data-day]')).toHaveCount(31);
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
    await expect(strip.getByTestId('recurring-day-2026-10-01')).not.toHaveAttribute('data-kind');
    const chart = page.getByTestId('recurring-chart');
    const readout = chart.getByTestId('chart-readout');
    await expect(chart.getByRole('heading', {name: 'Days this month'})).toBeVisible();
    await expect(chart.getByText('Paid', {exact: true}).first()).toBeVisible();
    await expect(chart.getByText('Coming', {exact: true}).first()).toBeVisible();
    await expect(chart.getByText('Late', {exact: true}).first()).toBeVisible();
    const [stripTop, listTop] = await Promise.all([
      boxOf(strip),
      boxOf(page.locator('main section[aria-label] h2').first()),
    ]);
    await strip.getByTestId('recurring-day-2026-10-20').hover();
    await expect(readout).toHaveText('Tue 20 Oct');
    await expect(chart.getByText('Coming', {exact: true}).first()).toBeHidden();
    await expect(figureOf(page)).toHaveText('Due that day€40.00Example Internet');
    expect((await boxOf(strip)).y).toBe(stripTop.y);
    expect((await boxOf(page.locator('main section[aria-label] h2').first())).y).toBe(listTop.y);
    await page.getByRole('heading', {name: 'Recurring', level: 1}).hover();
    await expect(readout).toHaveText('');
    await expect(figureOf(page)).toContainText('Left to pay in October€117.00');
    await strip.getByTestId('recurring-day-2026-10-03').hover();
    await expect(readout).toHaveText('Sat 3 Oct');
    const dayAction = page.getByRole('button', {name: 'Tuesday 20 October, coming'});
    await dayAction.focus();
    await expect(readout).toHaveText('Tue 20 Oct');
    await expect(figureOf(page)).toHaveText('Due that day€40.00Example Internet');
    await expect(strip.getByTestId('recurring-day-2026-10-20')).toHaveCSS('outline-style', 'solid');
    await dayAction.blur();
    await expect(readout).toHaveText('Sat 3 Oct');
    await page.getByRole('heading', {name: 'Recurring', level: 1}).hover();
    await expect(readout).toHaveText('');
    await expect(
      chart.getByRole('table', {name: 'Payments by day, October 2026'}).getByRole('row'),
    ).toHaveText([
      'DayPaymentsPaidComingLate',
      'Saturday 3 October, paidExample Gym€29.99',
      'Monday 12 October, lateExample Energy€77.00',
      'Tuesday 20 October, comingExample Internet€40.00',
      'Sunday 25 October, comingExample Employer+€2,500.00',
    ]);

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
    const listTop = async () =>
      (await boxOf(page.locator('main section[aria-label] h2').first())).y;
    const monthTop = await listTop();
    await showView(page, 'All');
    expect(Math.abs((await listTop()) - monthTop)).toBeLessThanOrEqual(1);

    await expect(figureOf(page)).toHaveText('Bills cost about€176.99a month, €2,123.88 a year');
    const chart = page.getByTestId('recurring-chart');
    await expect(chart.getByRole('heading', {name: 'Next 12 months'})).toBeVisible();
    const months = chart.getByRole('table', {name: 'Bills expected per month'}).getByRole('row');
    await expect(months).toHaveText([
      'MonthBillsAmount',
      'October 20263 bills€146.99',
      'November 20264 bills€236.99',
      'December 20263 bills€146.99',
      'January 20273 bills€146.99',
      'February 20274 bills€236.99',
      'March 20273 bills€146.99',
      'April 20273 bills€146.99',
      'May 20274 bills€236.99',
      'June 20273 bills€146.99',
      'July 20273 bills€146.99',
      'August 20274 bills€236.99',
      'September 20273 bills€146.99',
    ]);
    const chartTop = (await boxOf(panelChart(chart).locator('svg.recharts-surface'))).y;
    const figureBox = await boxOf(figureOf(page));
    await inspectBar(page, chartBars(chart).nth(1));
    await expect(chart.getByTestId('chart-readout')).toHaveText('Nov 2026');
    await expect(figureOf(page)).toHaveText('Bills that month€2374 bills');
    expect(await boxOf(figureOf(page))).toEqual(figureBox);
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

    await page.reload();
    await expect(page.getByRole('radio', {name: 'All'})).toBeChecked();

    await page.getByRole('button', {name: '1 late', exact: true}).click();
    await expect(page.getByRole('radio', {name: 'This month'})).toBeChecked();
    await expect(section(page, 'Late')).toBeInViewport();
  });
}

test.describe('on a touch screen', () => {
  test.use({hasTouch: true});

  test('a tap on the day strip shows the nearest day and goes to it until Escape or a tap elsewhere, and a drag reads the days until released', async ({
    page,
    browserName,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/recurring');
    const strip = page.getByTestId('recurring-day-strip');
    const readout = page.getByTestId('recurring-chart').getByTestId('chart-readout');
    const centre = async (day: string) => {
      const box = await boxOf(strip.getByTestId(`recurring-day-${day}`));
      return {x: box.x + box.width / 2, y: box.y + box.height - 4};
    };
    const twentieth = await centre('2026-10-20');
    // Beside the bar, still within a finger's reach of it.
    await page.touchscreen.tap(twentieth.x + 14, twentieth.y);
    await expect(readout).toHaveText('Tue 20 Oct');
    await expect(figureOf(page)).toHaveText('Due that day€40.00Example Internet');
    await expect(section(page, 'Tuesday 20 October')).toBeInViewport();
    await page.keyboard.press('Escape');
    await expect(readout).toHaveText('');
    await strip.scrollIntoViewIfNeeded();
    const again = await centre('2026-10-20');
    await page.touchscreen.tap(again.x, again.y);
    await expect(readout).toHaveText('Tue 20 Oct');
    await page.getByRole('heading', {name: 'Recurring', level: 1}).tap();
    await expect(readout).toHaveText('');

    test.skip(browserName !== 'chromium', 'Touch drags go through Chromium DevTools.');
    // The tap's smooth scroll ends before the page goes back to the strip.
    await expect
      .poll(() =>
        pageScroller(page).evaluate(async (element) => {
          const before = element.scrollTop;
          await new Promise((resolve) => setTimeout(resolve, 200));
          return element.scrollTop === before;
        }),
      )
      .toBe(true);
    await pageScroller(page).evaluate((element) => element.scrollTo(0, 0));
    const touch = await page.context().newCDPSession(page);
    const [third, twelfth] = await Promise.all([centre('2026-10-03'), centre('2026-10-12')]);
    await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [third]});
    await expect(readout).toHaveText('Sat 3 Oct');
    for (let step = 1; step <= 6; step++)
      await touch.send('Input.dispatchTouchEvent', {
        type: 'touchMove',
        touchPoints: [{x: third.x + ((twelfth.x - third.x) * step) / 6, y: third.y}],
      });
    await expect(readout).toHaveText('Mon 12 Oct');
    await expect(figureOf(page)).toHaveText('Late€77.00Example Energy');
    await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
    await expect(readout).toHaveText('');
    await expect(figureOf(page)).toContainText('Left to pay in October€117.00');
    expect(await pageScroller(page).evaluate((element) => element.scrollTop)).toBe(0);
  });
});
