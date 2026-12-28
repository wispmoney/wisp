import type {Locator, Page} from '@playwright/test';
import type {TestBankTransactionInput} from '@wisp/contracts';

import {expect, settingsDialog, test} from '../../fixtures';
import {
  animationsSettled,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
} from '../../utils/layout';
import {
  allRecurring,
  backToAll,
  calendar,
  calendarDay,
  closeDetails,
  costOf,
  detail,
  doneThisMonth,
  figureOf,
  hideSwitch,
  openListedSeries,
  row,
  section,
  showAllRecurring,
  wheelTo,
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
    .locator('main section[aria-label]:has(> ul)')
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

  test.describe(`at ${viewport.width}px`, () => {
    test.use({viewport});

    test('shows what is due in the next 30 days, what was paid this month and the days with payments', async ({
      page,
    }) => {
      await page.goto('/upcoming');

      await expect(page.getByRole('tab', {name: 'Bills'})).toHaveAttribute('aria-selected', 'true');
      await expect(figureOf(page)).toContainText('€146.99');
      await expect(figureOf(page)).toContainText('3 bills in the next 30 days');
      await expect(doneThisMonth(page)).toHaveText('Paid in October€29.99');
      await expect(calendarDay(page, '2026-10-12')).toHaveAccessibleName(
        'Monday 12 October, 1 bill, about €77, late',
      );
      await expect(calendarDay(page, '2026-10-15')).toHaveAccessibleName(
        'Today, Thursday 15 October, no payments',
      );
      await expect(calendarDay(page, '2026-10-15')).toBeDisabled();
      await expect(calendar(page).getByRole('button').last()).toHaveAttribute(
        'data-day',
        '2026-11-13',
      );
      for (const day of ['2026-10-14', '2026-11-14'])
        await expect(calendarDay(page, day)).toHaveCount(0);
    });

    test('lists late payments first, then day by day, and folds the later and the paid ones', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await expect
        .poll(() => sectionNames(page))
        .toEqual(['Late', 'Tuesday 20 October', 'Tuesday 3 November', 'Thursday 12 November']);
      await expect(section(page, 'Late')).toContainText('€77.00');
      await expect(row(section(page, 'Late'), ENERGY)).toContainText(
        'Expected 12 Oct · 3 days late',
      );
      await expect(row(section(page, 'Late'), ENERGY)).toContainText('about €77');
      await expect(row(section(page, 'Tuesday 20 October'), INTERNET)).toContainText('€40.00');
      await expectNoHorizontalOverflow(page);

      const later = page.getByRole('button', {name: 'Later', exact: true});
      const paid = page.getByRole('button', {name: /^Paid in October/});
      await expect(later).toHaveAttribute('aria-expanded', 'false');
      await expect(paid).toHaveAttribute('aria-expanded', 'false');
      await later.click();
      const november = section(page, 'November');
      await expect(november).toContainText('€130.00');
      await expect(row(november, INTERNET)).toContainText('Monthly · 20 Nov');
      await expect(row(november, 'Example Insurer')).toContainText('Quarterly · 25 Nov');
      await expect(row(november, GYM)).toHaveCount(0);
      await paid.click();
      await expect(paid).toContainText('€29.99');
      await expect(row(page, GYM).filter({hasText: 'Paid 3 Oct'})).toContainText('€29.99');
    });

    test('a pressed day shows only its payments and stays in the address, while the calendar and the total stay as they are', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      const day = calendarDay(page, '2026-11-03');
      await expect(day).toBeEnabled();
      const before = await boxOf(day);
      await day.click();

      await expect(day).toHaveAttribute('aria-pressed', 'true');
      await expect(page).toHaveURL(/[?&]day=2026-11-03/);
      const chosen = section(page, 'Tuesday 3 November');
      await expect(chosen).toContainText('€29.99');
      await expect(chosen.getByRole('listitem')).toHaveCount(1);
      await expect(section(page, 'Late')).toBeVisible();
      await expect(section(page, 'Tuesday 20 October')).toBeHidden();
      await expect(page.getByRole('button', {name: 'Later', exact: true})).toBeHidden();
      await expect(figureOf(page)).toContainText('€146.99');
      expect(await boxOf(day)).toEqual(before);

      await page.reload();
      await expect(chosen).toBeVisible();
      await chosen.getByRole('button', {name: 'All dates'}).click();
      await expect(page).not.toHaveURL(/day=/);
      await expect(section(page, 'Tuesday 20 October')).toBeVisible();
      await expect(day).toBeFocused();
    });

    test('Income has its own figures and list, the calendar stays put, and an icon on Bills says something is late there', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await expect(figureOf(page)).toContainText('€146.99');
      const calendarTop = (await boxOf(calendar(page))).y;
      await page.getByRole('tab', {name: 'Income'}).click();
      await expect(page).toHaveURL(/[?&]kind=income/);
      await expect(figureOf(page)).toContainText('€2,500.00');
      await expect(figureOf(page)).toContainText('1 payment in the next 30 days');
      await expect(doneThisMonth(page)).toHaveCount(0);
      await expect(section(page, 'Sunday 25 October')).toContainText('Example Employer');
      expect((await boxOf(calendar(page))).y).toBe(calendarTop);
      await page.reload();
      await expect(page.getByRole('tab', {name: 'Income'})).toHaveAttribute(
        'aria-selected',
        'true',
      );
      const bills = page.getByRole('tab', {name: 'Bills'});
      await expect(bills).toHaveAccessibleName('Bills, 1 late');
      await expect(bills.locator('svg')).toBeVisible();
      await bills.click();
      await expect(bills).toHaveAttribute('aria-selected', 'true');
      await expect(bills).toHaveAccessibleName('Bills');
      await expect(page.getByRole('tab', {name: 'Income'})).toHaveAccessibleName('Income');
      await expect(section(page, 'Late')).toBeInViewport();
    });

    test('the keyboard walks the days with payments and Escape shows every date again', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await expect(calendarDay(page, '2026-10-20')).toBeEnabled();
      await calendarDay(page, '2026-10-20').focus();
      await page.keyboard.press('ArrowRight');
      await expect(calendarDay(page, '2026-10-25')).toBeFocused();
      await page.keyboard.press('ArrowRight');
      await expect(calendarDay(page, '2026-11-03')).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(calendarDay(page, '2026-10-20')).toBeFocused();
      await page.keyboard.press('ArrowUp');
      await expect(calendarDay(page, '2026-10-12')).toBeFocused();
      await page.keyboard.press('ArrowDown');
      await page.keyboard.press('ArrowDown');
      await expect(calendarDay(page, '2026-11-03')).toBeFocused();
      await page.keyboard.press('Home');
      await expect(calendarDay(page, '2026-10-12')).toBeFocused();
      await page.keyboard.press('End');
      await expect(calendarDay(page, '2026-11-12')).toBeFocused();
      await page.keyboard.press('ArrowLeft');
      await page.keyboard.press('Enter');
      await expect(section(page, 'Tuesday 3 November')).toContainText(GYM);
      await page.keyboard.press('Escape');
      await expect(section(page, 'Tuesday 20 October')).toBeVisible();
      await expect(calendarDay(page, '2026-11-03')).toBeFocused();
    });

    test('a payment opens over the list and Back closes it at the row it was opened from', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      const opened = row(section(page, 'Thursday 12 November'), ENERGY).getByRole('button');
      await opened.click();
      await expect(page).toHaveURL(/[?&]series=[0-9a-f]{32}/);
      await expect(page.getByRole('dialog')).toHaveCount(wide ? 0 : 1);
      await expect(detail(page).getByRole('term').first()).toHaveText('Expected');
      await expect(detail(page).getByRole('definition').first()).toHaveText(
        'Mon 12 Oct · 3 days late',
      );
      await page.reload();
      await expect(detail(page)).toContainText(ENERGY);
      await page.goBack();
      await expect(detail(page)).toBeHidden();
      await expect(page).not.toHaveURL(/series=/);
    });

    test('closing a payment leaves the page where it was with focus on its row, and Forward opens it again', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      const opened = row(section(page, 'Thursday 12 November'), ENERGY).getByRole('button');
      await opened.focus();
      const at = await boxOf(opened);
      await opened.click();
      await closeDetails(page);
      await expect(opened).toBeFocused();
      expect(await boxOf(opened)).toEqual(at);
      await page.goForward();
      await expect(detail(page)).toContainText(ENERGY);
    });

    test('All recurring takes focus at its title, and Close, Escape or the browser’s Back returns it to its button', async ({
      page,
    }) => {
      await page.goto('/');
      await page.getByRole('link', {name: 'Upcoming', exact: true}).click();
      const all = page.getByRole('button', {name: 'All recurring', exact: true});
      await expect(all).toBeEnabled();
      const ways = [
        () => allRecurring(page).getByRole('button', {name: 'Close', exact: true}).press('Enter'),
        () => page.keyboard.press('Escape'),
        () => page.goBack(),
      ];
      for (const goBack of ways) {
        await all.focus();
        await page.keyboard.press('Enter');
        await expect(
          allRecurring(page).getByRole('heading', {name: 'All recurring'}),
        ).toBeFocused();
        await goBack();
        await expect(page).toHaveURL(/\/upcoming$/);
        await expect(all).toBeFocused();
      }
      await page.keyboard.press('Enter');
      await expect(allRecurring(page)).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(allRecurring(page)).toBeHidden();
      await page.goBack();
      await expect(page).toHaveURL(/:\d+\/$/);
    });

    test('a payment opened by keyboard takes focus, and Escape returns it to its row', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      const opened = row(section(page, 'Thursday 12 November'), ENERGY).getByRole('button');
      await opened.focus();
      await page.keyboard.press('Enter');
      const frame = detail(page);
      await expect(frame).toContainText(ENERGY);
      await expect
        .poll(() => frame.evaluate((one) => one.contains(document.activeElement)))
        .toBe(true);
      await page.keyboard.press('Escape');
      await expect(detail(page)).toBeHidden();
      await expect(opened).toBeFocused();
    });

    test('hiding a late bill takes it out of the figures, and Undo puts it back', async ({
      page,
    }) => {
      await page.goto('/upcoming');
      await row(section(page, 'Late'), ENERGY).getByRole('button').first().click();
      await hideSwitch(page).click();
      await expect(hideSwitch(page)).toHaveAccessibleDescription(/^It goes on/);
      await closeDetails(page);
      await expect(page.getByText('Hidden from recurring payments.')).toBeVisible();
      await expect(figureOf(page)).toContainText('€69.99');
      await expect(section(page, 'Late')).toBeHidden();
      await page.getByRole('button', {name: 'Undo'}).click();
      await expect(page.getByText('Hidden from recurring payments.')).toBeHidden();
      await expect(row(section(page, 'Late'), ENERGY)).toBeVisible();
    });

    test('All recurring lists what bills cost by category and income beside the page, a payment opens in it, and Back returns to its row', async ({
      page,
    }) => {
      await page.goto('/upcoming?kind=income');
      await showAllRecurring(page);
      await expect(page).toHaveURL(/view=all/);
      const all = allRecurring(page);
      await expect(costOf(page)).toContainText('€176.99');
      await expect(costOf(page)).toContainText('€2,123.88 a year');
      const groups = ['Housing and utilities', 'Services', 'Insurance', 'Health and fitness'];
      await expect(
        all.getByRole('heading', {level: 2}).filter({hasNotText: 'All recurring'}),
      ).toHaveText([...groups, 'Income']);
      const costs = await Promise.all(
        groups.map((name) => section(all, name).locator('header').innerText()),
      );
      const cents = costs.map((text) => Number(/€([\d.]+) a month/.exec(text)![1]) * 100);
      expect(Math.round(cents.reduce((sum, one) => sum + one, 0))).toBe(176_99);
      await expect(row(section(all, 'Insurance'), 'Example Insurer')).toContainText('€90.00 each');
      await expect(section(all, 'Income')).toContainText('+€2,500.00 a month');
      await expectNoHorizontalOverflow(page);

      await page.setViewportSize({width: viewport.width, height: 500});
      const insurer = row(all, 'Example Insurer').getByRole('button');
      await wheelTo(all, row(section(all, 'Income'), 'Example Employer'), 150);
      await insurer.hover();
      const place = await boxOf(insurer);
      await openListedSeries(page, 'Example Insurer');
      await backToAll(page);
      await expect(insurer).toBeFocused();
      await animationsSettled(all);
      expect(layoutShifts(place, await boxOf(insurer))).toEqual([]);
      await openListedSeries(page, 'Example Insurer');
      const payments = detail(page).getByRole('list', {name: 'Payments to Example Insurer'});
      await payments.getByRole('link').first().click();
      await expect(payments).toBeHidden();
      await page.goBack();
      await expect(payments).toBeVisible();
      await page.goBack();
      await animationsSettled(all);
      expect(layoutShifts(place, await boxOf(insurer))).toEqual([]);
      await openListedSeries(page, 'Example Insurer');
      await page.reload();
      await expect(detail(page)).toContainText('Example Insurer');
      await backToAll(page);
      await page.goBack();
      await expect(all).toBeHidden();
      await expect(page).toHaveURL(/\/upcoming\?kind=income$/);
      await expect(page.getByRole('tab', {name: 'Income'})).toHaveAttribute(
        'aria-selected',
        'true',
      );
    });
  });
}

const lights = (group: Locator) =>
  group.evaluate((element) => {
    const probe = document.createElement('i');
    probe.style.background = 'var(--color-day-lit)';
    document.body.append(probe);
    const lit = getComputedStyle(probe).backgroundColor;
    probe.remove();
    const days = [...document.querySelectorAll<HTMLElement>('[data-day]')];
    const rows = [...element.querySelectorAll('li > button')];
    return {
      days: days
        .filter((day) => getComputedStyle(day).backgroundColor === lit)
        .map((day) => day.dataset.day),
      rows: rows.filter(
        (row) => getComputedStyle(row, '::before').backgroundColor !== 'rgba(0, 0, 0, 0)',
      ).length,
    };
  });

test('a day tints itself and all its payments, and a payment only itself and its day, by the mouse or by keyboard focus, whichever moved last', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [
      {
        transactions: MONTHS.map((month) =>
          payment(`${month}-03`, '-12.50', 'Example Pool', 'HEALTH'),
        ),
      },
    ],
  });
  await page.setViewportSize({width: 1280, height: 800});
  await page.goto('/upcoming');
  const DAY = '2026-11-03';
  const day = calendarDay(page, DAY);
  const group = section(page, 'Tuesday 3 November');
  const gym = row(group, GYM);
  const expectLit = (days: string[], rows: number) =>
    expect.poll(() => lights(group)).toEqual({days, rows});
  await expect(gym).toBeVisible();
  await day.hover();
  await expectLit([DAY], 2);
  await gym.hover();
  await expectLit([DAY], 1);
  await page.getByRole('heading', {level: 1}).hover();
  await expectLit([], 0);

  await day.hover();
  await day.focus();
  await page.keyboard.press('ArrowRight');
  const other = page.locator('[data-day]:focus');
  const next = (await other.getAttribute('data-day'))!;
  expect(next).not.toBe(DAY);
  await expectLit([next], 0);
  await other.press('Enter');
  await expect(calendarDay(page, next)).toHaveAttribute('aria-pressed', 'true');
  await page.keyboard.press('Enter');
  await expectLit([next], 0);
  const box = await boxOf(day);
  await page.mouse.move(box.x + 6, box.y + 6);
  await expectLit([DAY], 2);
  await gym.hover();
  await page.keyboard.press('ArrowLeft');
  await expect(day).toBeFocused();
  await expectLit([DAY], 2);
  await page.keyboard.press('ArrowRight');
  await expectLit([next], 0);

  await day.click();
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await day.click();
  await expect(day).toHaveAttribute('aria-pressed', 'false');
  await expectLit([DAY], 2);

  await page.keyboard.press('Enter');
  await expect(day).toHaveAttribute('aria-pressed', 'true');
  await group.getByRole('button', {name: 'All dates'}).press('Enter');
  await expect(day).toHaveAttribute('aria-pressed', 'false');
  await expect(day).toBeFocused();
  await expectLit([DAY], 2);
  await gym.getByRole('button').focus();
  await expectLit([DAY], 1);
});

test('the calendar stands still while a payment opens beside it on a wide screen', async ({
  page,
}) => {
  await page.setViewportSize({width: 1280, height: 800});
  await page.goto('/upcoming');
  await expect(section(page, 'Late')).toBeVisible();
  await expectLoaded(page);
  const before = await boxOf(calendar(page));
  await row(section(page, 'Late'), ENERGY).getByRole('button').first().click();
  await expect(detail(page)).toContainText(ENERGY);
  await animationsSettled(detail(page));
  expect(layoutShifts(before, await boxOf(calendar(page)))).toEqual([]);
  await page.keyboard.press('Escape');
  await expect(detail(page)).toBeHidden();
  await expect(row(section(page, 'Late'), ENERGY).getByRole('button').first()).toBeFocused();
});

test('an address with a day that has no payments shows every date', async ({page}) => {
  await page.goto('/upcoming?day=2026-10-16&view=month');
  await expect(section(page, 'Tuesday 20 October')).toBeVisible();
  await expect(page).toHaveURL(/\/upcoming$/);
});

test('Undo brings a hidden bill back while Settings is open, and leaves Settings open', async ({
  page,
}) => {
  await page.setViewportSize({width: 1280, height: 800});
  await page.goto('/upcoming');
  await row(section(page, 'Late'), ENERGY).getByRole('button').first().click();
  await hideSwitch(page).click();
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
});
