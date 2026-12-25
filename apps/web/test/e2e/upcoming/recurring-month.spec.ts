import type {Page} from '@playwright/test';
import type {TestBankTransactionInput} from '@wisp/contracts';

import {expect, settingsDialog, test} from '../../fixtures';
import {boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {coloursIn} from '../../utils/pixels';
import {
  barChart,
  closeDetails,
  detail,
  figureOf,
  readout,
  row,
  section,
  showView,
} from '../../utils/upcoming';

const AS_OF = '2026-10-15';
const ENERGY = 'Example Energy';
const GYM = 'Example Gym';
const INTERNET = 'Example Internet';
const MONTHS = ['2026-05', '2026-06', '2026-07', '2026-08', '2026-09', '2026-10'];

const payment = (
  bookingDate: string,
  amount: string,
  counterpartyName: string,
  category: NonNullable<TestBankTransactionInput['category']>,
): TestBankTransactionInput => ({
  amount,
  bookingDate,
  counterpartyName,
  description: counterpartyName,
  category,
  categoryStatus: 'COMPLETED',
  categorySource: 'AI',
});

test.use({timezoneId: 'Europe/Amsterdam'});

const sectionNames = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('region')
    .evaluateAll((all) => all.flatMap((one) => one.getAttribute('aria-label') ?? []));

test.beforeEach(async ({page, bankData}) => {
  await bankData({
    accounts: [
      {
        transactions: [
          ...MONTHS.map((month) => payment(`${month}-03`, '-29.99', GYM, 'HEALTH')),
          ...['61.00', '95.00', '48.00', '80.00', '77.00'].map((amount, index) =>
            payment(`${MONTHS[index]}-12`, `-${amount}`, ENERGY, 'HOUSING_AND_UTILITIES'),
          ),
          ...MONTHS.slice(0, 5).map((month) =>
            payment(`${month}-20`, '-40.00', INTERNET, 'SERVICES'),
          ),
          ...MONTHS.slice(0, 5).map((month) =>
            payment(`${month}-25`, '2500.00', 'Example Employer', 'INCOME'),
          ),
          ...['2026-02-25', '2026-05-25', '2026-08-25'].map((date) =>
            payment(date, '-90.00', 'Example Insurer', 'INSURANCE'),
          ),
        ],
      },
    ],
  });
  await page.clock.setFixedTime(new Date(`${AS_OF}T10:00:00Z`));
});

for (const viewport of [
  {width: 1280, height: 800},
  {width: 390, height: 844},
]) {
  const wide = viewport.width >= 1024;

  test(`the month's bar splits what is paid, late and still due, and names each part on hover without moving the list at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/upcoming');

    await expect(page.getByRole('radio', {name: 'This month'})).toBeChecked();
    await expect(figureOf(page)).toHaveText(
      'Left to pay in October€117.00Bills this month€29.99 paid of €146.99 · +€2,500.00 income to come',
    );
    const chart = barChart(page);
    const reading = readout(chart);
    await expect(chart.getByRole('img')).toHaveAccessibleName(
      'Paid €29.99, Late €77.00, Still due €40.00',
    );
    const segments = chart.getByTestId('recurring-bar-segment');
    const widths = await segments.evaluateAll((parts) =>
      parts.map((part) => part.getBoundingClientRect().width),
    );
    expect(widths).toHaveLength(3);
    expect(widths[1] / widths[0]).toBeCloseTo(77 / 29.99, 1);
    expect(widths[2] / widths[0]).toBeCloseTo(40 / 29.99, 1);
    const lateHeading = section(page, 'Late').getByRole('heading', {level: 2});
    const listTop = await boxOf(lateHeading);
    await segments.nth(1).hover();
    await expect(reading).toHaveText('Late · €77.00');
    await expect(figureOf(page)).toContainText('Left to pay in October€117.00');
    expect(await boxOf(lateHeading)).toEqual(listTop);
    await segments.nth(2).hover();
    await expect(reading).toHaveText('Still due · €40.00');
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
    await page.getByRole('heading', {name: 'Upcoming', level: 1}).hover();
    await expect(reading).toHaveCount(0);
  });

  test(`the month lists late bills first, then the rest by day, folds the paid ones and ends with next month at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/upcoming');

    await expect
      .poll(() => sectionNames(page))
      .toEqual(['Late', 'Tuesday 20 October', 'Sunday 25 October', 'Paid in October', 'November']);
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
    await expect(row(november, 'Example Insurer')).toContainText('Quarterly · 25 Nov');
    await expectNoHorizontalOverflow(page);

    const edge = await boxOf(paidFold);
    const corner = {x: edge.x + 2, y: edge.y + 2, width: 1, height: 1};
    const resting = await coloursIn(page, corner);
    await paidFold.hover();
    await expect.poll(() => coloursIn(page, corner), 'the hover tint').not.toEqual(resting);
    await paidFold.click();
    await expect(paidFold).toHaveAttribute('aria-expanded', 'true');
    await expect(row(section(page, 'Paid in October'), GYM)).toContainText('Paid 3 Oct');
  });

  test(`a late bill opens at its address and stays open after a reload at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/upcoming');

    await row(section(page, 'Late'), ENERGY).getByRole('button').click();
    await expect(page).toHaveURL(/[?&]series=[0-9a-f]{32}/);
    await expect(detail(page)).toContainText('Example Energy');
    await expect(page.getByRole('dialog')).toHaveCount(wide ? 0 : 1);
    await expect(detail(page).getByRole('term').first()).toHaveText('Expected');
    await expect(detail(page).getByRole('term').nth(1)).toHaveText('Usually');
    await expect(detail(page).getByRole('definition').first()).toHaveText(
      'Mon 12 Oct · 3 days late',
    );
    await expect(detail(page).getByRole('definition').nth(1)).toHaveText('€77');
    await page.reload();
    await expect(detail(page)).toContainText('Example Energy');
  });

  test(`hiding a late bill takes it out of what is left to pay, and Undo puts it back, at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/upcoming');
    await row(section(page, 'Late'), ENERGY).getByRole('button').click();
    await detail(page).getByRole('switch', {name: 'Hide from recurring bills and totals'}).click();
    await expect(page.getByText('Hidden from recurring payments.')).toBeVisible();
    await closeDetails(page);
    await expect(figureOf(page)).toContainText('Left to pay in October€40.00');
    await expect(section(page, 'Late')).toBeHidden();
    await expect(page.getByRole('button', {name: 'Show 1 hidden'})).toBeVisible();
    await page.getByRole('button', {name: 'Undo'}).click();
    await expect(page.getByText('Hidden from recurring payments.')).toBeHidden();
    await expect(row(section(page, 'Late'), ENERGY)).toBeVisible();
    await expect(figureOf(page)).toContainText('Left to pay in October€117.00');
  });

  test(`shows what bills cost by category, the quarterly and yearly bills coming up, then income, and the late count leads back to Late at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await page.goto('/upcoming');
    const summary = await boxOf(figureOf(page));
    const listTop = async (first: string) =>
      (await boxOf(section(page, first).getByRole('heading', {level: 2}))).y;
    const monthTop = await listTop('Late');
    await showView(page, 'All');
    expect(await boxOf(figureOf(page))).toEqual(summary);
    expect(await listTop('Coming up')).toBe(monthTop);

    await expect(figureOf(page)).toHaveText(
      'Monthly bills cost about€176.99Bills by category€2,123.88 a year',
    );
    const chart = barChart(page);
    await expect(chart.getByRole('img')).toHaveAccessibleName(
      'Housing and utilities €77.00 a month, Services €40.00 a month, Insurance €30.00 a month, Health and fitness €29.99 a month',
    );
    await chart.getByTestId('recurring-bar-segment').nth(2).hover();
    await expect(chart.getByTestId('recurring-bar-segment').nth(2)).toHaveCSS(
      'cursor',
      'crosshair',
    );
    await expect(readout(chart)).toHaveText('Insurance · €30.00 a month');
    await expect(readout(chart).locator('svg')).toHaveCount(1);
    expect(await listTop('Coming up')).toBe(monthTop);
    await page.getByRole('heading', {name: 'Upcoming', level: 1}).hover();
    await expect(readout(chart)).toHaveCount(0);
    await expect
      .poll(() => sectionNames(page))
      .toEqual([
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
    await expect(row(section(page, 'Insurance'), 'Example Insurer')).toContainText('€90.00 each');
    await expect(section(page, 'Income')).toContainText('+€2,500.00 a month');
    await expectNoHorizontalOverflow(page);

    await row(section(page, 'Coming up'), 'Example Insurer').getByRole('button').click();
    await expect(detail(page)).toContainText('Example Insurer');
    await closeDetails(page);

    await page.reload();
    await expect(page.getByRole('radio', {name: 'All'})).toBeChecked();

    await page.getByRole('button', {name: '1 late', exact: true}).click();
    await expect(page.getByRole('radio', {name: 'This month'})).toBeChecked();
    await expect(section(page, 'Late')).toBeInViewport();
  });
}

test('Undo brings a hidden bill back while Settings is open, and leaves Settings open', async ({
  page,
}) => {
  await page.setViewportSize({width: 1280, height: 800});
  await page.goto('/upcoming');
  await row(section(page, 'Late'), ENERGY).getByRole('button').click();
  await detail(page).getByRole('switch', {name: 'Hide from recurring bills and totals'}).click();
  await expect(page.getByText('Hidden from recurring payments.')).toBeVisible();
  await closeDetails(page);
  await page.getByRole('link', {name: 'Settings', exact: true}).click();
  await expect(settingsDialog(page).root).toBeVisible();
  await page.getByRole('button', {name: 'Undo'}).click();
  await expect(page.getByText('Hidden from recurring payments.')).toBeHidden();
  await expect(settingsDialog(page).root).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(settingsDialog(page).root).toBeHidden();
  await expect(row(section(page, 'Late'), ENERGY)).toBeVisible();
  await expect(figureOf(page)).toContainText('Left to pay in October€117.00');
});

test.describe('on a touch screen', () => {
  test.use({hasTouch: true});

  test('a tap on a part of the bar names it until Escape or a tap elsewhere', async ({page}) => {
    await page.setViewportSize({width: 390, height: 844});
    await page.goto('/upcoming');
    const chart = barChart(page);
    const reading = readout(chart);
    const segments = chart.getByTestId('recurring-bar-segment');
    await segments.first().tap();
    await expect(reading).toHaveText('Paid · €29.99');
    await page.keyboard.press('Escape');
    await expect(reading).toHaveCount(0);
    await segments.nth(1).tap();
    await expect(reading).toHaveText('Late · €77.00');
    await page.getByRole('heading', {name: 'Upcoming', level: 1}).tap();
    await expect(reading).toHaveCount(0);
  });
});
