import type {Page} from '@playwright/test';

import {
  HOME_REVIEW_COUNTS,
  USUAL_SPENDING,
  homeHistory,
  mockSyntheticHome,
} from '../../data/home-history.data';
import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {shownPeriod} from '../../utils/insights';
import {countAfterToasts} from '../../utils/toasts';

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

/**
 * Late categorization or conversion changes Home's figures without any sync status change: once `enriched`,
 * November's rent is €400 higher and nothing is left to review.
 */
async function mockDerivedData(page: Page) {
  const state = {enriched: false, reads: {pace: 0, recurring: 0, review: 0}};
  const before = homeHistory();
  const after = homeHistory({
    spending: (month) =>
      month === '2026-11'
        ? {HOUSING_AND_UTILITIES: 1600}
        : {...USUAL_SPENDING, ...(month === '2026-03' ? {TRAVEL: 1500} : {})},
  });
  await mockSyntheticHome(page, {history: before, clock: 'installed'});
  const current = () => (state.enriched ? after : before);
  await page.route('**/bank-transactions/spending-pace?**', (route) => {
    state.reads.pace++;
    return fulfillJson(
      route,
      current().paceOf(new URL(route.request().url()).searchParams.get('asOf')!),
    );
  });
  await page.route('**/recurring-series?**', (route) => {
    state.reads.recurring++;
    return route.fallback();
  });
  await page.route('**/bank-transactions/review-counts', (route) => {
    state.reads.review++;
    return fulfillJson(
      route,
      state.enriched
        ? {
            ...HOME_REVIEW_COUNTS,
            needsReview: 0,
            categorizationFailed: 0,
            uncategorized: 0,
          }
        : HOME_REVIEW_COUNTS,
    );
  });
  return state;
}

test('Home refreshes its figures and the review badge every 30 seconds while visible', async ({
  page,
  homePage,
}) => {
  const state = await mockDerivedData(page);
  await page.goto('/');
  await expect(homePage.paceFigure).toHaveText('€1,200');
  await expect(
    page.getByRole('link', {name: 'Transactions, 3 uncategorized'}).first(),
  ).toBeVisible();
  await expect.poll(() => state.reads).toEqual({pace: 1, recurring: 1, review: 1});

  state.enriched = true;
  await page.clock.runFor(29_000);
  expect(state.reads).toEqual({pace: 1, recurring: 1, review: 1});
  await page.clock.runFor(1_500);
  await expect(homePage.paceFigure).toHaveText('€1,600');
  await expect(page.getByRole('link', {name: 'Transactions', exact: true}).first()).toBeVisible();
  await expect.poll(() => state.reads).toEqual({pace: 2, recurring: 2, review: 2});
  await expect(homePage.balanceFigure).toHaveText('€24,300');
});

test('a month is read once, ahead of being opened, and opens again from cache within 30 seconds', async ({
  page,
}) => {
  await mockSyntheticHome(page);
  const reads: string[] = [];
  page.on('request', (request) => {
    const {pathname, searchParams} = new URL(request.url());
    if (/\/(period-spending|one-off-purchases|recurring-series\/changes)$/.test(pathname))
      reads.push((searchParams.get('period') ?? searchParams.get('month')!).slice(0, 7));
  });
  const readsOf = (month: string) => reads.filter((read) => read === month).length;
  await page.goto('/insights?period=2026-09');
  const figure = page.getByTestId('spending-figure');
  await expect(figure).toContainText('€2,000');
  await expect.poll(() => reads).toEqual(['2026-09', '2026-09', '2026-09']);

  // Pointing at the arrow reads the month it opens, and stepping to it the one after.
  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.hover();
  await expect.poll(() => readsOf('2026-08')).toBe(3);
  await previous.click();
  await expect(shownPeriod(page, 'August 2026')).toBeVisible();
  await expect(figure).toContainText('€2,000');
  await expect.poll(() => readsOf('2026-07')).toBe(3);

  await page.getByRole('button', {name: 'Next month'}).click();
  await expect(shownPeriod(page, 'September 2026')).toBeVisible();
  await expect(figure).toContainText('€2,000');
  expect([readsOf('2026-08'), readsOf('2026-09')]).toEqual([3, 3]);
});

test('a month that can’t be read ahead says nothing and loads once it is opened', async ({
  page,
}) => {
  await mockSyntheticHome(page);
  let refused = 0;
  let limited = true;
  await page.route('**/bank-transactions/period-spending?**', (route) => {
    const month = new URL(route.request().url()).searchParams.get('period')!;
    if (!limited || !month.startsWith('2026-08')) return route.fallback();
    refused++;
    return route.fulfill({status: 429, json: {retryAfterSeconds: 60}});
  });
  await page.goto('/insights?period=2026-09');
  await expect(page.getByTestId('spending-figure')).toContainText('€2,000');
  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.hover();
  await expect.poll(() => refused).toBe(1);
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(0);

  limited = false;
  await previous.click();
  await expect(shownPeriod(page, 'August 2026')).toBeVisible();
  await expect(page.getByTestId('spending-figure')).toContainText('€2,000');
});

test('a rate-limited read is reported once, in its place, with the wait, and not retried before the next refresh', async ({
  page,
  homePage,
}) => {
  await mockSyntheticHome(page, {clock: 'installed'});
  let reads = 0;
  await page.route('**/bank-transactions/spending-pace?**', (route) => {
    reads++;
    return route.fulfill({status: 429, json: {retryAfterSeconds: 60}});
  });
  await page.goto('/');
  await expect(homePage.monthBand.getByRole('alert')).toContainText(
    "Couldn't load this month's spendingToo many requests for now. Try again in about 1 minute.",
  );
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);

  // Past every retry delay (1, 2 and 4 seconds) but well before the next 30-second refresh.
  await page.clock.runFor(10_000);
  expect(reads).toBe(1);
});

test('Home does not refresh while the tab is hidden', async ({page, homePage}) => {
  const state = await mockDerivedData(page);
  await page.goto('/');
  await expect(homePage.paceFigure).toHaveText('€1,200');
  await expect.poll(() => state.reads).toEqual({pace: 1, recurring: 1, review: 1});
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => 'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await page.clock.runFor(95_000);
  expect(state.reads).toEqual({pace: 1, recurring: 1, review: 1});
});
