import type {Page} from '@playwright/test';
import type {RecurringSeries} from '@wisp/contracts';

import {DUE_BILL_TODAY as TODAY, dueBill as bill} from '../../data/due-bill.data';
import {mockRecurringPage, recurringLists} from '../../data/recurring.data';
import {expect, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {rowHeights} from '../../utils/calendar-rows';
import {atLargeText, atUsualText, expectNoHorizontalOverflow} from '../../utils/layout';
import {calendar, calendarDay, figureOf, row, section} from '../../utils/upcoming';

test.use({
  timezoneId: 'Europe/Amsterdam',
  serviceWorkers: 'block',
  storageState: {cookies: [], origins: []},
});

const LISTS = '**/recurring-series?**';
const PHONE = bill(1, 'Example Phone', '2026-10-20');

test.beforeEach(async ({page}) => {
  await page.clock.setFixedTime(new Date(`${TODAY}T10:00:00Z`));
});

for (const width of [320, 390, 1000, 1440])
  test(`at ${width}px the calendar's rows keep their height while loading, also when the payments changed since the last visit, and only a first or last row without payments is low`, async ({
    page,
  }) => {
    test.slow();
    await page.setViewportSize({width, height: 900});
    const visit = async (bills: RecurringSeries[]) => {
      await mockRecurringPage(page, recurringLists(bills));
      const release = await holdRequests(page, LISTS, {times: 1});
      let waiting;
      try {
        await page.goto('/upcoming');
        await expect(
          page.getByRole('status', {name: 'Loading your bills and income'}),
        ).toBeVisible();
        await page.evaluate(() => document.fonts.ready);
        waiting = await rowHeights(page);
      } finally {
        release();
      }
      await expect(calendarDay(page, '2026-10-20')).toBeEnabled();
      expect(await rowHeights(page)).toEqual(waiting);
      return waiting;
    };
    const [high, ...others] = await visit([PHONE]);
    expect(high).toBeGreaterThanOrEqual(48);
    expect(others).toEqual([high, high, high, high]);
    const [first, ...next] = await visit([PHONE]);
    expect(first).toBeLessThan(high);
    expect(next).toEqual([high, high, high, first]);
    const today = bill(5, 'Example Gym', TODAY);
    expect(await visit([PHONE, today])).toEqual([first, ...next]);
    await calendarDay(page, TODAY).click();
    await expect(row(section(page, 'Today'), 'Example Gym')).toBeVisible();
    expect(await rowHeights(page)).toEqual([first, ...next]);
    expect(await visit([PHONE, today])).toEqual([high, ...next]);
  });

const WAGE = bill(40, 'Example Employer', '2026-10-27', {
  direction: 'INCOME',
  amount: '2780.55',
});
const BENEFITS = bill(41, 'Example Benefits', '2026-11-05', {direction: 'INCOME', amount: '85.00'});
const INSURANCE = bill(42, 'Example Insurance', '2026-10-27', {amount: '139.45'});
const HEATING = bill(43, 'Example Heating', '2026-10-30', {
  amount: '119.64',
  amountKind: 'VARIABLE',
});

const ABROAD = bill(44, 'Example Hosting', '2026-10-05', {
  amount: null,
  currency: 'USD',
  typicalAmount: '1482.40',
});

const amountsOn = (page: Page, day: string) =>
  calendarDay(page, day)
    .locator('[data-amount]')
    .evaluateAll((all) => all.map((one) => one.textContent));

for (const {width, text, small, large} of [
  {
    width: 1440,
    text: atUsualText,
    small: {bill: ['about €120'], income: ['+€85.00']},
    large: {bill: ['about €120'], both: ['€139.45', '+€2,780.55']},
  },
  {
    width: 390,
    text: atUsualText,
    small: {bill: ['€120'], income: ['+€85']},
    large: {bill: ['120'], both: ['139', '+2,781']},
  },
  {
    width: 320,
    text: atLargeText,
    small: {bill: [], income: []},
    large: {bill: [], both: []},
  },
])
  test(`at ${width}px${text === atLargeText ? ' and large text' : ''}, income stands beside the bills in one notation, and changing the tab moves nothing`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await mockRecurringPage(page, recurringLists([PHONE, HEATING], [BENEFITS]));
    await page.goto('/upcoming');
    await text(page, async () => {
      await expect(calendarDay(page, '2026-11-05')).toHaveAccessibleName(
        'Thursday 5 November, 1 recurring income, +€85.00',
      );
      await expect.poll(() => amountsOn(page, '2026-10-30')).toEqual(small.bill);
      expect(await amountsOn(page, '2026-11-05')).toEqual(small.income);
    });

    await mockRecurringPage(
      page,
      recurringLists([ABROAD, PHONE, HEATING, INSURANCE], [WAGE, BENEFITS]),
    );
    await page.goto('/upcoming');
    await expect(section(page, 'Late')).toContainText('$1,482.40');
    await text(page, async () => {
      const both = calendarDay(page, '2026-10-27');
      await expect(both).toHaveAccessibleName(
        'Tuesday 27 October, 1 bill, €139.45, 1 recurring income, +€2,780.55',
      );
      await expect(calendarDay(page, '2026-10-30')).toHaveAccessibleName(
        'Friday 30 October, 1 bill, about €120',
      );
      await expect.poll(() => amountsOn(page, '2026-10-27')).toEqual(large.both);
      expect(await amountsOn(page, '2026-10-30')).toEqual(large.bill);
      const places = () =>
        calendar(page)
          .locator('button, button [aria-hidden] *')
          .evaluateAll((all) =>
            all.map((one) => {
              const {x, y, width, height} = one.getBoundingClientRect();
              return [x, y, width, height].map(Math.round).join(' ');
            }),
          );
      const before = await places();
      await page.getByRole('tab', {name: 'Income'}).click();
      await expect(figureOf(page)).toContainText('2 expected in the next 30 days');
      expect(await places()).toEqual(before);
      await both.click();
      const day = section(page, 'Tuesday 27 October');
      await expect(day.getByRole('listitem')).toHaveCount(2);
      await expect(day.getByRole('listitem').first()).toContainText('Example Insurance');
      await expect(day.getByRole('listitem').last()).toContainText('Example Employer');
      await expect(day.locator('[data-group-heading]')).toHaveText('Tuesday 27 OctoberAll dates');
      expect(await places()).toEqual(before);
      await expectNoHorizontalOverflow(page);
    });
  });
