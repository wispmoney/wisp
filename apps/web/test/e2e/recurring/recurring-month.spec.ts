import type {RecurringSeriesLists} from '@wisp/contracts';

import {RECURRING_USER_AUTH_FILE} from '../../constants/auth.constants';
import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {closeDetails, detail, figureOf, row, section, showView} from '../../utils/recurring';
import {settingsDialog} from '../../utils/settings';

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

  test(`shows what is left to pay this month in a bar and by day, then next month, opens a bill at its address and hides it with undo at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/recurring');

    await expect(page.getByRole('radio', {name: 'This month'})).toBeChecked();
    await expect(figureOf(page)).toHaveText(
      'Left to pay in October€117.00Bills this month€29.99 paid of €146.99 · +€2,500.00 income to come',
    );
    const chart = page.getByTestId('recurring-chart');
    const readout = chart.getByTestId('chart-readout');
    await expect(chart.getByRole('img')).toHaveAccessibleName(
      'Paid €29.99, Late €77.00, Still due €40.00',
    );
    const segments = chart.getByTestId('recurring-bar-segment');
    const widths = await segments.evaluateAll((parts) =>
      parts.map((part) => part.getBoundingClientRect().width),
    );
    expect(widths).toHaveLength(3);
    // Each part's length follows its amount.
    expect(widths[1] / widths[0]).toBeCloseTo(77 / 29.99, 1);
    expect(widths[2] / widths[0]).toBeCloseTo(40 / 29.99, 1);
    const listTop = await boxOf(page.locator('main section[aria-label] h2').first());
    await segments.nth(1).hover();
    await expect(readout).toHaveText('Late · €77.00');
    await expect(figureOf(page)).toContainText('Left to pay in October€117.00');
    expect(await boxOf(page.locator('main section[aria-label] h2').first())).toEqual(listTop);
    await segments.nth(2).hover();
    await expect(readout).toHaveText('Still due · €40.00');
    await expect
      .poll(() =>
        segments.evaluateAll((parts) =>
          parts.map((part) => {
            const {height} = part.firstElementChild!.getBoundingClientRect();
            return [height, getComputedStyle(part.firstElementChild!).opacity];
          }),
        ),
      )
      .toEqual([
        [8, '0.4'],
        [8, '0.4'],
        [12, '1'],
      ]);
    await page.getByRole('heading', {name: 'Recurring', level: 1}).hover();
    await expect(readout).toHaveText('');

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

    await paidFold.click();
    await expect(paidFold).toHaveAttribute('aria-expanded', 'true');
    await expect(row(section(page, 'Paid in October'), GYM)).toContainText('Paid 3 Oct');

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
    // A toast's action answers what happened on the page, so Settings opened over it stays open.
    // Phones open Settings from Home alone.
    if (wide) {
      await page.getByRole('link', {name: 'Settings', exact: true}).click();
      await expect(settingsDialog(page)).toBeVisible();
    }
    await page.getByRole('button', {name: 'Undo'}).click();
    await expect(page.getByText('Hidden from recurring payments.')).toBeHidden();
    if (wide) {
      await expect(settingsDialog(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(settingsDialog(page)).toBeHidden();
    }
    await expect(row(section(page, 'Late'), ENERGY)).toBeVisible();
    await expect(figureOf(page)).toContainText('Left to pay in October€117.00');
  });

  test(`shows what bills cost by category, the quarterly and yearly bills coming up, then income, and the late count leads back to Late at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/recurring');
    const summary = await boxOf(figureOf(page));
    const listTop = async () =>
      (await boxOf(page.locator('main section[aria-label] h2').first())).y;
    const monthTop = await listTop();
    await showView(page, 'All');
    expect(await boxOf(figureOf(page))).toEqual(summary);
    expect(await listTop()).toBe(monthTop);

    await expect(figureOf(page)).toHaveText(
      'Monthly bills cost about€176.99Bills by category€2,123.88 a year',
    );
    const chart = page.getByTestId('recurring-chart');
    await expect(chart.getByRole('img')).toHaveAccessibleName(
      'Housing and utilities €77.00 a month, Services €40.00 a month, Insurance €30.00 a month, Health and fitness €29.99 a month',
    );
    await chart.getByTestId('recurring-bar-segment').nth(2).hover();
    await expect(chart.getByTestId('chart-readout')).toHaveText('Insurance · €30.00 a month');
    await expect(chart.getByTestId('chart-readout').locator('svg')).toHaveCount(1);
    expect(await listTop()).toBe(monthTop);
    await page.getByRole('heading', {name: 'Recurring', level: 1}).hover();
    await expect(chart.getByTestId('chart-readout')).toHaveText('');
    await expect(page.locator('main section[aria-label] h2')).toHaveText([
      'Coming up',
      'Housing and utilities',
      'Services',
      'Insurance',
      'Health and fitness',
      'Income',
    ]);
    await expect(section(page, 'Coming up').getByRole('listitem')).toHaveText([
      'Example InsurerNovNov€90.00',
    ]);
    await expect(section(page, 'Insurance')).toContainText('€30.00 a month');
    await expect(row(section(page, 'Insurance'), {name: 'Example Insurer'})).toContainText(
      '€90.00 each',
    );
    await expect(section(page, 'Income')).toContainText('+€2,500.00 a month');
    await expectNoHorizontalOverflow(page);

    await row(section(page, 'Coming up'), {name: 'Example Insurer'}).getByRole('button').click();
    await expect(detail(page)).toContainText('Example Insurer');
    await closeDetails(page);

    await page.reload();
    await expect(page.getByRole('radio', {name: 'All'})).toBeChecked();

    await page.getByRole('button', {name: '1 late', exact: true}).click();
    await expect(page.getByRole('radio', {name: 'This month'})).toBeChecked();
    await expect(section(page, 'Late')).toBeInViewport();
  });
}

test.describe('on a touch screen', () => {
  test.use({hasTouch: true});

  test('a tap on a part of the bar names it until Escape or a tap elsewhere', async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/recurring');
    const chart = page.getByTestId('recurring-chart');
    const readout = chart.getByTestId('chart-readout');
    const segments = chart.getByTestId('recurring-bar-segment');
    await segments.first().tap();
    await expect(readout).toHaveText('Paid · €29.99');
    await page.keyboard.press('Escape');
    await expect(readout).toHaveText('');
    await segments.nth(1).tap();
    await expect(readout).toHaveText('Late · €77.00');
    await page.getByRole('heading', {name: 'Recurring', level: 1}).tap();
    await expect(readout).toHaveText('');
  });
});
