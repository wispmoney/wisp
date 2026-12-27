import type {Locator, Page} from '@playwright/test';
import type {DataCoverage} from '@wisp/contracts';

import {fetchedThrough, onDay, payments} from '../../data/recurring-bank-data.data';
import {expect, test} from '../../fixtures';
import {errorReply, holdRequests, mockApi, rateLimited} from '../../utils/api-mocks';
import {animationsSettled, boxOf, expectLoaded, layoutShifts} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import {
  calendar,
  calendarDay,
  cancelSwitch,
  closeButton,
  closeDetails,
  detail,
  figureOf,
  hideSwitch,
  leftThisMonth,
  properties,
  row,
  section,
} from '../../utils/upcoming';

const LISTS = '**/recurring-series?**';
const EXPECTED = '**/recurring-series/expected?**';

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

for (const {today, paidThrough, days, to, sunday, outside} of [
  {
    today: '2026-10-05',
    paidThrough: '2026-09',
    days: [2, 12, 28],
    to: '2026-11-03',
    sunday: '2026-11-08',
    outside: 11,
  },
  {
    today: '2026-10-31',
    paidThrough: '2026-09',
    days: [8, 20, 31],
    to: '2026-11-29',
    sunday: '2026-11-29',
    outside: 5,
  },
  {
    today: '2026-03-01',
    paidThrough: '2026-02',
    days: [1, 15, 28],
    to: '2026-03-30',
    sunday: '2026-04-05',
    outside: 12,
  },
])
  test(`on ${today}, the days listed add up to the total, nothing before today counts in it, and the calendar shows whole weeks`, async ({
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
    const inWindow = await sumOf(page.locator('main section:not([aria-label="Late"]) > ul > li'));
    expect(inWindow).toBeGreaterThan(0);
    const total = await figureOf(page).locator('.figure').first().textContent();
    expect(centsIn(total!)).toBe(inWindow);
    const shown = calendar(page).getByRole('button');
    expect((await shown.count()) % 7).toBe(0);
    await expect(shown.first()).toHaveAccessibleName(/Monday/);
    await expect(shown.last()).toHaveAttribute('data-day', sunday);
    await expect(calendarDay(page, to)).not.toHaveAccessibleName(/not in the next 30 days/);
    const grey = shown.filter({hasText: 'not in the next 30 days'});
    await expect(grey.last()).toBeDisabled();
    await expect(grey).toHaveCount(outside);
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

test('a bill whose bank has no data for its day waits under that day, outside the total, and its details say so too', async ({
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
  await expect(figureOf(page)).toContainText('1 bill in the next 30 days');
  await expect(leftThisMonth(page)).toHaveText('Left to pay in October€30.00');
  await expect(row(section(page, 'Friday 20 November'), PHONE)).toContainText('Monthly');
  await row(waiting, PHONE).getByRole('button').click();
  await expect(properties(page).first()).toHaveText(
    'ExpectedTue 20 OctNo data yet from Example Bank',
  );
  await expect(detail(page).getByText(/late/).filter({visible: true})).toHaveCount(0);
});

for (const width of [320, 390, 1440])
  test(`at ${width}px the details of a bill waiting for its bank stay in place, with the focus, while a failed read of what the banks covered is tried again and succeeds, and name the bank at the next opening`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await bankData(phoneBill('2026-10-18'));
    await at(page, '2026-10-22');
    const coverage = '**/bank-connections/coverage?**';
    let isDown = true;
    await errorReply(page, coverage, {
      when: () => isDown,
      status: 404,
      body: {statusCode: 404, message: 'Not found.'},
    });
    await page.goto('/upcoming');
    const open = () => row(section(page, 'Tuesday 20 October'), PHONE).getByRole('button').click();
    await open();
    await expect(properties(page).first()).toHaveText('ExpectedTue 20 Oct');
    const payments = detail(page).getByRole('list', {name: `Payments to ${PHONE}`});
    await expect(payments).toBeVisible();
    await expectLoaded(detail(page));
    await animationsSettled(detail(page));
    const places = () =>
      Promise.all(
        [properties(page).last(), hideSwitch(page), cancelSwitch(page), payments].map(boxOf),
      );
    const before = await places();
    await hideSwitch(page).focus();
    const release = await holdRequests(page, coverage);
    isDown = false;
    try {
      await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
      await expect.poll(() => release.held.length).toBe(1);
      expect(await countAfterToasts(page, hideSwitch(page))).toBe(1);
      await expect(hideSwitch(page)).toBeFocused();
      const answered = page.waitForResponse(coverage);
      release();
      await (await answered).finished();
      expect(await countAfterToasts(page, hideSwitch(page))).toBe(1);
      await expect(hideSwitch(page)).toBeFocused();
      expect(layoutShifts(before, await places())).toEqual([]);
    } finally {
      release();
    }
    await closeDetails(page);
    await open();
    await expect(properties(page).first()).toHaveText(
      'ExpectedTue 20 OctNo data yet from Example Bank',
    );
  });

test('details opened while a saved answer about the banks is read again name the bank once the new answer is in', async ({
  page,
  bankData,
}) => {
  await bankData(phoneBill('2026-10-18'));
  await at(page, '2026-10-22');
  const coverage = '**/bank-connections/coverage?**';
  await mockApi<DataCoverage>(page, coverage, {
    from: '2026-10-22',
    to: '2026-10-22',
    lastCoveredDay: null,
    accounts: [],
  });
  await page.goto('/upcoming');
  const waiting = row(section(page, 'Tuesday 20 October'), PHONE);
  await expect(waiting).toBeVisible();
  await expect(waiting).not.toContainText('No data yet');
  await expectLoaded(page);
  await page.unroute(coverage);
  const release = await holdRequests(page, coverage);
  try {
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await expect.poll(() => release.held.length).toBe(1);
    await waiting.getByRole('button').click();
    await expect(properties(page).first()).toHaveText(/^ExpectedTue 20 Oct/);
  } finally {
    release();
  }
  await expect(properties(page).first()).toHaveText(
    'ExpectedTue 20 OctNo data yet from Example Bank',
  );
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
  await closeButton(page).click();
  await expect(detail(page)).toBeHidden();
  await page.goBack();
  await expect(page).toHaveURL(/\/help$/);
});

for (const {press, address, shown} of [
  {press: 'a day', address: /upcoming\?day=2026-11-20$/, shown: 'Friday 20 November'},
  {press: 'a kind', address: /upcoming\?kind=income$/, shown: 'Income in the next 30 days'},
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
    const target = {'a day': day, 'a kind': kind}[press]!;
    const pressAndLeave = async () => {
      await expect(detail(page)).toContainText(PHONE);
      await target.click();
      await expect(detail(page)).toBeHidden();
      await expect(page).toHaveURL(address);
      await expect(section(page, shown)).toBeInViewport();
      await expect(target).toBeFocused();
      await page.goBack();
      await expect(page).toHaveURL(/:\d+\/$/);
    };

    await page.goto('/');
    await page.getByRole('link', {name: 'Upcoming', exact: true}).click();
    await row(section(page, 'Late'), PHONE).getByRole('button').first().click();
    await expect(page).toHaveURL(/series=/);
    const link = page.url();
    await pressAndLeave();
    await page.goto(link);
    await pressAndLeave();
  });

test('on 31 January the total waits for the first of March', async ({page, bankData}) => {
  await bankData(
    fetchedThrough('2026-01-31', [
      ...payments(
        'Example Rent',
        'HOUSING_AND_UTILITIES',
        onDay(['2025-10', '2025-11', '2025-12', '2026-01'], 1).map((date) => [date, '-650.00']),
      ),
    ]),
  );
  await page.clock.setFixedTime(new Date('2026-01-31T10:00:00Z'));
  const release = await holdRequests(page, EXPECTED);
  try {
    await page.goto('/upcoming');
    await expect(figureOf(page).getByRole('status')).toHaveText('Updating this figure');
    await expect(calendarDay(page, '2026-02-01')).toBeEnabled();
  } finally {
    release();
  }
  await expect(calendarDay(page, '2026-03-01')).toBeEnabled();
  await expect(figureOf(page)).toContainText('€1,300.00');
  await expect(figureOf(page)).toContainText('2 bills in the next 30 days');
});

test('when the recurring payments fail to load, a first load says so and a refresh keeps the figures', async ({
  page,
  bankData,
}) => {
  await bankData(phoneBill('2026-10-15'));
  await at(page, '2026-10-15');
  await rateLimited(page, LISTS);
  await page.goto('/upcoming');
  await expect(page.getByText("Couldn't load recurring payments")).toBeVisible();
  await expect(page.getByRole('button', {name: 'All recurring'})).toHaveCount(0);
  await page.unroute(LISTS);
  await page.getByRole('button', {name: 'Try again'}).click();
  await expect(leftThisMonth(page)).toHaveText('Left to pay in October€30.00');

  await rateLimited(page, LISTS);
  const refused = page.waitForResponse((response) => response.status() === 429);
  await page.context().setOffline(true);
  await page.context().setOffline(false);
  await refused;
  await expect(leftThisMonth(page)).toHaveText('Left to pay in October€30.00');
  await expect(page.getByText("Couldn't load recurring payments")).toHaveCount(0);
});
