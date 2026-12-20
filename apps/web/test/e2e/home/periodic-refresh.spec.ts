import type {Page, Request} from '@playwright/test';

import {HOME_NOW, homeBankData, paid, toCategorize} from '../../data/home-bank-data.data';
import {expect, home, test} from '../../fixtures';
import {rateLimited} from '../../utils/api-mocks';
import {shownPeriod} from '../../utils/insights';
import {countAfterToasts} from '../../utils/toasts';

test.use({timezoneId: 'Europe/Amsterdam'});

test.beforeEach(async ({bankData}) => {
  await bankData(homeBankData());
});

const PACE = '**/bank-transactions/spending-pace?**';

async function countReads(page: Page) {
  const reads = {pace: 0, recurring: 0, review: 0};
  page.on('request', (request) => {
    const url = request.url();
    if (url.includes('/bank-transactions/spending-pace?')) reads.pace++;
    else if (url.includes('/recurring-series?')) reads.recurring++;
    else if (url.endsWith('/bank-transactions/review-counts')) reads.review++;
  });
  await page.clock.install({time: HOME_NOW});
  return reads;
}

const readsAugust = (request: Request) =>
  request.url().includes('/bank-transactions/period-spending?') &&
  new URL(request.url()).searchParams.get('period')!.startsWith('2026-08');

const spent = (page: Page, period: string) =>
  page.getByRole('region', {name: `Spent in ${period}`});

test('Home refreshes its figures and the review badge every 30 seconds while visible', async ({
  page,
  bankData,
}) => {
  const reads = await countReads(page);
  await page.goto('/');
  await expect(home(page).pace.getByText('€1,200', {exact: true})).toBeVisible();
  await expect(
    page.getByRole('link', {name: 'Transactions, 3 uncategorized'}).first(),
  ).toBeVisible();
  await expect.poll(() => reads).toEqual({pace: 1, recurring: 1, review: 1});

  await bankData({
    accounts: [
      {
        transactions: [
          paid('2026-11-03', '-400.00', 'Example Store', 'SHOPPING'),
          toCategorize('2026-11-04', '-6.00', 'Example Kiosk'),
        ],
      },
    ],
  });
  await page.clock.runFor(29_000);
  expect(reads).toEqual({pace: 1, recurring: 1, review: 1});
  await page.clock.runFor(1_500);
  await expect(home(page).pace.getByText('€1,606', {exact: true})).toBeVisible();
  await expect(
    page.getByRole('link', {name: 'Transactions, 4 uncategorized'}).first(),
  ).toBeVisible();
  await expect.poll(() => reads).toEqual({pace: 2, recurring: 2, review: 2});
  await expect(home(page).balance.getByText('€24,300', {exact: true})).toBeVisible();
});

test('a month is read once, ahead of being opened, and opens again from cache within 30 seconds', async ({
  page,
}) => {
  await page.clock.setFixedTime(HOME_NOW);
  const reads: string[] = [];
  page.on('request', (request) => {
    const {pathname, searchParams} = new URL(request.url());
    if (/\/(period-spending|one-off-purchases|recurring-series\/changes)$/.test(pathname))
      reads.push((searchParams.get('period') ?? searchParams.get('month')!).slice(0, 7));
  });
  const readsOf = (month: string) => reads.filter((read) => read === month).length;
  await page.goto('/insights?period=2026-09');
  await expect(spent(page, 'September 2026')).toContainText('€2,005');
  await expect.poll(() => reads).toEqual(['2026-09', '2026-09', '2026-09']);

  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.hover();
  await expect.poll(() => readsOf('2026-08')).toBe(3);
  await previous.click();
  await expect(shownPeriod(page, 'August 2026')).toBeVisible();
  await expect(spent(page, 'August 2026')).toContainText('€1,965');
  await expect.poll(() => readsOf('2026-07')).toBe(3);

  await page.getByRole('button', {name: 'Next month'}).click();
  await expect(shownPeriod(page, 'September 2026')).toBeVisible();
  await expect(spent(page, 'September 2026')).toContainText('€2,005');
  expect([readsOf('2026-08'), readsOf('2026-09')]).toEqual([3, 3]);
});

test('a month that can’t be read ahead says nothing and loads once it is opened', async ({
  page,
}) => {
  await page.clock.setFixedTime(HOME_NOW);
  let refused = 0;
  let limited = true;
  page.on('request', (request) => {
    if (limited && readsAugust(request)) refused++;
  });
  await rateLimited(page, '**/bank-transactions/period-spending?**', {
    body: {statusCode: 429, message: 'Too Many Requests', retryAfterSeconds: 60},
    when: (request) => limited && readsAugust(request),
  });
  await page.goto('/insights?period=2026-09');
  await expect(spent(page, 'September 2026')).toContainText('€2,005');
  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.hover();
  await expect.poll(() => refused).toBe(1);
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(0);

  limited = false;
  await previous.click();
  await expect(shownPeriod(page, 'August 2026')).toBeVisible();
  await expect(spent(page, 'August 2026')).toContainText('€1,965');
});

test('a rate-limited read is reported once, in its place, with the wait, and not retried before the next refresh', async ({
  page,
}) => {
  await page.clock.install({time: HOME_NOW});
  let reads = 0;
  page.on('request', (request) => {
    if (request.url().includes('/bank-transactions/spending-pace?')) reads++;
  });
  await rateLimited(page, PACE, {
    body: {statusCode: 429, message: 'Too Many Requests', retryAfterSeconds: 60},
  });
  await page.goto('/');
  await expect(home(page).monthBand.getByRole('alert')).toContainText(
    "Couldn't load this month's spendingToo many requests for now. Try again in about 1 minute.",
  );
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);

  await page.clock.runFor(10_000);
  expect(reads).toBe(1);
});

test('Home does not refresh while the tab is hidden', async ({page}) => {
  const reads = await countReads(page);
  await page.goto('/');
  await expect(home(page).pace.getByText('€1,200', {exact: true})).toBeVisible();
  await expect.poll(() => reads).toEqual({pace: 1, recurring: 1, review: 1});
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => 'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(95_000);
  expect(reads).toEqual({pace: 1, recurring: 1, review: 1});
});
