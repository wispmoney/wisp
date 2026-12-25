import type {Locator, Page} from '@playwright/test';

import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {expect, test} from '../../fixtures';
import {rateLimited} from '../../utils/api-mocks';
import {calendarDay, detail, figureOf, row, section, showAllRecurring} from '../../utils/upcoming';

test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const at = (page: Page, day: string) => page.clock.setFixedTime(new Date(`${day}T10:00:00Z`));

const centsIn = (text: string) => Math.round(Number(text.replace(/[^\d.]/g, '')) * 100);

async function sumOf(rows: Locator) {
  const amounts = await rows.evaluateAll((all) =>
    all.map((one) => /€[\d,]+\.\d\d/.exec(one.textContent ?? '')?.[0] ?? ''),
  );
  return amounts.reduce((total, amount) => total + centsIn(amount), 0);
}

const months = (first: string, count: number) =>
  Array.from({length: count}, (_, index) =>
    new Date(Date.UTC(Number(first.slice(0, 4)), Number(first.slice(5)) - 1 + index, 1))
      .toISOString()
      .slice(0, 7),
  );

for (const {today, paidThrough, days, to} of [
  {today: '2026-10-05', paidThrough: '2026-09', days: [2, 12, 28], to: '2026-11-03'},
  {today: '2026-10-31', paidThrough: '2026-09', days: [8, 20, 31], to: '2026-11-29'},
  {today: '2026-03-01', paidThrough: '2026-02', days: [1, 15, 28], to: '2026-03-30'},
])
  test(`on ${today}, the days listed add up to the total and nothing before today counts in it`, async ({
    page,
    bankData,
  }) => {
    const through = Date.UTC(Number(paidThrough.slice(0, 4)), Number(paidThrough.slice(5)) - 6, 1);
    const paidIn = months(new Date(through).toISOString().slice(0, 7), 6);
    await bankData(
      fetchedThrough(
        today,
        days.flatMap((day, index) =>
          payments(
            `Example Bill ${index + 1}`,
            'SERVICES',
            paidIn.map((month) => {
              const last = new Date(
                Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5)), 0),
              ).getUTCDate();
              return [
                `${month}-${String(Math.min(day, last)).padStart(2, '0')}`,
                `-${index + 1}1.10`,
              ];
            }),
          ),
        ),
      ),
    );
    await at(page, today);
    await page.goto('/upcoming');
    const listed = page.locator('main section[aria-label]:has(> ul)');
    await expect(listed.first()).toBeVisible();
    const inWindow = await sumOf(page.locator('main section:not(#upcoming-late) > ul > li'));
    expect(inWindow).toBeGreaterThan(0);
    const total = await figureOf(page).locator('.figure').first().textContent();
    expect(centsIn(total!)).toBe(inWindow);
    await expect(calendarDay(page, to)).toBeVisible();
    await expect(
      page.getByRole('group', {name: 'Payment days'}).getByRole('button').last(),
    ).toHaveAttribute('data-day', to);
  });

const PHONE = 'Example Phone';
const phoneBill = (through: string) =>
  fetchedThrough(
    through,
    payments(
      PHONE,
      'SERVICES',
      onDay(['2026-05', '2026-06', '2026-07', '2026-08', '2026-09'], 20).map((date) => [
        date,
        '-30.00',
      ]),
    ),
  );

test('a bill whose bank has no data for its day waits under that day, outside the total', async ({
  page,
  bankData,
}) => {
  await bankData(phoneBill('2026-10-18'));
  await at(page, '2026-10-22');
  await page.goto('/upcoming');
  const waiting = section(page, 'Tuesday 20 October');
  await expect(row(waiting, PHONE)).toContainText('No data yet from Example Bank');
  await expect(section(page, 'Late')).toHaveCount(0);
  await expect(calendarDay(page, '2026-10-20')).toBeEnabled();
  await expect(figureOf(page)).toContainText('1 payment · Next 30 days');
  await expect(figureOf(page)).toContainText('€30.00 left to pay in October');
  await expect(row(section(page, 'Friday 20 November'), PHONE)).toContainText('Monthly');
});

test('a payment opened by its link closes without a Back step that opens it again', async ({
  page,
  bankData,
}) => {
  await bankData(phoneBill('2026-10-15'));
  await at(page, '2026-10-15');
  await page.goto('/upcoming');
  await row(page, PHONE).first().getByRole('button').click();
  await expect(detail(page)).toContainText(PHONE);
  const link = page.url();
  await page.goto('/help');
  await page.goto(link);
  await expect(detail(page)).toContainText(PHONE);
  await detail(page).getByRole('button', {name: 'Close details'}).click();
  await expect(detail(page)).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/help$/);
});

for (const {press, address, shown} of [
  {press: 'a day', address: /upcoming\?day=2026-11-20$/, shown: 'Friday 20 November'},
  {press: 'a kind', address: /upcoming\?kind=income$/, shown: 'Income in the next 30 days'},
  {press: 'the late count', address: /upcoming$/, shown: 'Late'},
])
  test(`a press on ${press} closes an open payment, and Back leaves Upcoming`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1280, height: 800});
    await bankData(phoneBill('2026-10-22'));
    await at(page, '2026-10-22');
    const day = calendarDay(page, '2026-11-20');
    const kind = page.getByRole('tab', {name: 'Income'});
    const lateCount = page.getByRole('button', {name: '1 late', exact: true});
    const [target, focused] = {
      'a day': [day, day],
      'a kind': [kind, kind],
      'the late count': [lateCount, section(page, 'Late')],
    }[press]!;
    const pressAndLeave = async () => {
      await expect(detail(page)).toContainText(PHONE);
      await target.click();
      await expect(detail(page)).toBeHidden();
      await expect(page).toHaveURL(address);
      await expect(section(page, shown)).toBeInViewport();
      await expect(focused).toBeFocused();
      await page.goBack();
      await expect(page).toHaveURL(/:\d+\/$/);
    };

    await page.goto('/');
    await page.getByRole('link', {name: 'Upcoming', exact: true}).click();
    await row(section(page, 'Late'), PHONE).getByRole('button').click();
    await expect(page).toHaveURL(/series=/);
    const link = page.url();
    await pressAndLeave();
    await page.goto(link);
    await pressAndLeave();
  });

test('the late count in All recurring ends at Late and leaves no Back step behind', async ({
  page,
  bankData,
}) => {
  await bankData(phoneBill('2026-10-22'));
  await at(page, '2026-10-22');
  await page.goto('/help');
  await page.goto('/upcoming');
  await showAllRecurring(page);
  await row(page, PHONE).first().getByRole('button').click();
  await expect(detail(page)).toContainText(PHONE);
  await page.keyboard.press('Escape');
  await expect(detail(page)).toBeHidden();
  await page.getByRole('button', {name: '1 late', exact: true}).click();
  const late = section(page, 'Late');
  await expect(late).toBeFocused();
  await expect(late).toBeInViewport({ratio: 1});
  await expect(row(late, PHONE)).toHaveCount(1);
  await page.goBack();
  await expect(page).toHaveURL(/\/help$/);
});

test('All recurring opens when only the next 30 days fail', async ({page, bankData}) => {
  await bankData(phoneBill('2026-10-15'));
  await at(page, '2026-10-15');
  await rateLimited(page, '**/recurring-series/expected?**');
  await page.goto('/upcoming?view=all');
  await expect(row(page, PHONE).first()).toBeVisible();
  await expect(figureOf(page)).toContainText('€30.00');
  await expect(page.getByText("Couldn't load recurring payments")).toHaveCount(0);
});

for (const failing of ['**/recurring-series?**', '**/recurring-series/expected?**'])
  test(`when ${failing.slice(3, -3)} fails, a first load says so and a refresh keeps the figures`, async ({
    page,
    bankData,
  }) => {
    await bankData(phoneBill('2026-10-15'));
    await at(page, '2026-10-15');
    await rateLimited(page, failing);
    await page.goto('/upcoming');
    await expect(page.getByText("Couldn't load recurring payments")).toBeVisible();
    await expect(page.getByRole('button', {name: 'All recurring'})).toHaveCount(0);
    await page.unroute(failing);
    await page.getByRole('button', {name: 'Try again'}).click();
    await expect(figureOf(page)).toContainText('€30.00 left to pay in October');

    await rateLimited(page, failing);
    const refused = page.waitForResponse((response) => response.status() === 429);
    await page.context().setOffline(true);
    await page.context().setOffline(false);
    await refused;
    await expect(figureOf(page)).toContainText('€30.00 left to pay in October');
    await expect(page.getByText("Couldn't load recurring payments")).toHaveCount(0);
  });
