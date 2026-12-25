import type {Page, Request} from '@playwright/test';

import {HOME_NOW, homeBankData, paid, toCategorize} from '../../data/home-bank-data.data';
import {
  API_URL,
  expect,
  home,
  sidebar,
  test,
  transactionDetails,
  transactionList,
} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {runClock} from '../../utils/clock';
import {boxOf, expectLoaded, visibleText, wheelPage} from '../../utils/layout';
import {offlineStatus, readSavedData, refocus} from '../../utils/saved-data';
import {countAfterToasts} from '../../utils/toasts';
import {shownPeriod, spentFigure} from '../../utils/trends';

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

test('Home refreshes its figures and the review badge every 30 seconds while visible', async ({
  page,
  bankData,
}) => {
  const reads = await countReads(page);
  await page.goto('/');
  await expect(home(page).figure).toHaveText('€1,200.00');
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
  await runClock(page, 29_000);
  expect(reads).toEqual({pace: 1, recurring: 1, review: 1});
  await page.clock.runFor(1_500);
  await expect(home(page).figure).toHaveText('€1,606.00');
  await expect(
    page.getByRole('link', {name: 'Transactions, 4 uncategorized'}).first(),
  ).toBeVisible();
  await expect.poll(() => reads).toEqual({pace: 2, recurring: 2, review: 2});
  await expect(home(page).balance).toContainText('€24,300.00');
});

const homeFigure = (page: Page) => home(page).figure;
const septemberFigure = (page: Page) => spentFigure(page, 'September 2026');
const anyStaleLine = (page: Page) =>
  page.getByRole('status').filter({hasText: /^Couldn't update/, visible: true});
const staleLine = (page: Page) => anyStaleLine(page).filter({hasText: /· from 13:00$/});
const firstRow = (page: Page) => transactionList(page).rows.filter({visible: true}).first();

for (const {width, name, path, figures} of [
  {width: 390, name: 'Home', path: '/', figures: homeFigure},
  {width: 1000, name: 'Home', path: '/', figures: homeFigure},
  {width: 390, name: 'Transactions', path: '/transactions', figures: firstRow},
  {width: 1000, name: 'Transactions', path: '/transactions', figures: firstRow},
])
  test(`at ${width}px, ${name} keeps its figures after a failed refresh and says once from when they are, until the next good one, and no heading moves`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 844});
    await page.clock.install({time: HOME_NOW});
    let isFailing = false;
    await rateLimited(page, `${API_URL}/bank-transactions**`, {when: () => isFailing});
    await rateLimited(page, `${API_URL}/bank-transactions/**`, {when: () => isFailing});
    await page.goto(path);
    await expect(figures(page)).toBeVisible();
    await expectLoaded(page);
    const read = await visibleText(figures(page));
    const headings = page.getByRole('heading').filter({visible: true});
    const places = async () => Promise.all((await headings.all()).slice(0, 3).map(boxOf));
    const before = await places();
    const line = staleLine(page);

    isFailing = true;
    await runClock(page, 31_000);
    await refocus(page);
    await expect(line).toHaveCount(1);
    await expect(line).toBeInViewport({ratio: 1});
    expect(await places()).toEqual(before);
    expect(await visibleText(figures(page))).toBe(read);

    isFailing = false;
    await runClock(page, 31_000);
    await refocus(page);
    await expect(line).toHaveCount(0);
    expect(await places()).toEqual(before);
    await expect(sidebar(page).navigation).toBeVisible();
  });

for (const {name, path, read, shown} of [
  {name: 'payments coming up', path: '/', read: 'recurring-series', shown: homeFigure},
  {
    name: 'merchants',
    path: '/trends?period=2026-09&by=merchant',
    read: 'merchants',
    shown: septemberFigure,
  },
])
  test(`a failed refresh of ${name}, which are not saved for offline use, says from when the figures are`, async ({
    page,
  }) => {
    await page.clock.install({time: HOME_NOW});
    let isFailing = false;
    await rateLimited(page, new RegExp(`^${API_URL}/${read}`), {when: () => isFailing});
    await page.goto(path);
    await expect(shown(page)).toBeVisible();
    await expectLoaded(page);
    isFailing = true;
    await runClock(page, 31_000);
    await expect(staleLine(page)).toHaveCount(1);
  });

const readsPage = (first: boolean) => (request: Request) => {
  const index = new URL(request.url()).searchParams.get('pagination[pageIndex]');
  return index !== null && (index === '0') === first;
};

const savedListTimes = async (page: Page) =>
  (await readSavedData(page))?.clientState.queries
    .filter(({queryKey}) => queryKey[0] === 'bank-transactions')
    .map(({state}) => state.dataUpdatedAt);

async function openLongList(page: Page) {
  await page.setViewportSize({width: 1440, height: 900});
  await page.clock.install({time: HOME_NOW});
  await page.goto('/transactions');
  const {rows} = transactionList(page);
  await expect(rows).toHaveCount(50);
  await expectLoaded(page);
  return rows;
}

test('after a failed refresh, loading more rows leaves the line and its time, offline too, until all of the list is read again', async ({
  page,
  context,
}) => {
  let isFailing = false;
  await rateLimited(page, `${API_URL}/bank-transactions?**`, {
    when: (request) => isFailing && readsPage(true)(request),
  });
  const rows = await openLongList(page);
  await page.clock.runFor(1_000);
  const [read] = (await savedListTimes(page))!;
  isFailing = true;
  await runClock(page, 61_000);
  await refocus(page);
  await expect(staleLine(page)).toHaveCount(1);

  await expect(async () => {
    await wheelPage(page.getByRole('main'), 3000);
    await expect(rows).toHaveCount(100, {timeout: 1000});
  }).toPass();
  await expect(staleLine(page)).toHaveCount(1);
  await page.clock.runFor(1_000);
  await expect.poll(() => savedListTimes(page)).toEqual([read]);

  await context.setOffline(true);
  await expect(offlineStatus(page)).toHaveText("Offline · updated 13:00 · Can't save changes");

  isFailing = false;
  await context.setOffline(false);
  await runClock(page, 31_000);
  await refocus(page);
  await expect(offlineStatus(page)).toHaveCount(0);
  await expect(staleLine(page)).toHaveCount(0);
});

test('a saved change brings a fresh copy of the open transaction, so the line for its failed refresh goes', async ({
  page,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  await page.clock.install({time: HOME_NOW});
  let isFailing = false;
  await rateLimited(page, new RegExp(`^${API_URL}/bank-transactions/[0-9a-f-]{36}$`), {
    when: (request) => isFailing && request.method() === 'GET',
  });
  await page.goto('/transactions');
  await transactionList(page).rows.first().getByRole('button').first().click();
  const {inTotals, totalsChoice} = transactionDetails(page);
  await expect(inTotals).toBeVisible();
  await expectLoaded(page);
  isFailing = true;
  await runClock(page, 31_000);
  await refocus(page);
  await expect(staleLine(page)).toHaveCount(1);

  await inTotals.click();
  await totalsChoice('Left out').click();
  await expect(inTotals).toContainText('Left out');
  await expect(anyStaleLine(page)).toHaveCount(0);
});

test('rows that fail to load further down say nothing about the figures, also while the list refreshes', async ({
  page,
}) => {
  await rateLimited(page, `${API_URL}/bank-transactions?**`, {when: readsPage(false)});
  await openLongList(page);
  await expect(async () => {
    await wheelPage(page.getByRole('main'), 3000);
    await expect(transactionList(page).loadFailure).toBeVisible({timeout: 1000});
  }).toPass();
  await expect(anyStaleLine(page)).toHaveCount(0);

  const release = await holdRequests(page, `${API_URL}/bank-transactions?**`, {
    when: readsPage(true),
  });
  try {
    await runClock(page, 31_000);
    await refocus(page);
    await expect.poll(() => release.held.length).toBeGreaterThan(0);
    expect(await countAfterToasts(page, anyStaleLine(page))).toBe(0);
  } finally {
    release();
  }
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
  await page.goto('/trends?period=2026-09');
  await expect(spentFigure(page, 'September 2026')).toContainText('€2,005');
  await expect.poll(() => reads).toEqual(['2026-09', '2026-09', '2026-09']);

  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.hover();
  await expect.poll(() => readsOf('2026-08')).toBe(3);
  await previous.click();
  await expect(shownPeriod(page, 'August 2026')).toBeVisible();
  await expect(spentFigure(page, 'August 2026')).toContainText('€1,965');
  await expect.poll(() => readsOf('2026-07')).toBe(3);

  await page.getByRole('button', {name: 'Next month'}).click();
  await expect(shownPeriod(page, 'September 2026')).toBeVisible();
  await expect(spentFigure(page, 'September 2026')).toContainText('€2,005');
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
  await page.goto('/trends?period=2026-09');
  await expect(spentFigure(page, 'September 2026')).toContainText('€2,005');
  const previous = page.getByRole('button', {name: 'Previous month'});
  await previous.hover();
  await expect.poll(() => refused).toBe(1);
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(0);

  limited = false;
  await previous.click();
  await expect(shownPeriod(page, 'August 2026')).toBeVisible();
  await expect(spentFigure(page, 'August 2026')).toContainText('€1,965');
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
  await expect(home(page).spending.getByRole('alert')).toContainText(
    "Couldn't load this month's spendingToo many requests. Try again in about 1 minute.",
  );
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);

  await page.clock.runFor(10_000);
  expect(reads).toBe(1);
});

test('Home does not refresh while the tab is hidden', async ({page}) => {
  const reads = await countReads(page);
  await page.goto('/');
  await expect(home(page).figure).toHaveText('€1,200.00');
  await expect.poll(() => reads).toEqual({pace: 1, recurring: 1, review: 1});
  await page.evaluate(() => {
    Object.defineProperty(document, 'visibilityState', {configurable: true, get: () => 'hidden'});
    document.dispatchEvent(new Event('visibilitychange'));
  });
  await runClock(page, 95_000);
  expect(reads).toEqual({pace: 1, recurring: 1, review: 1});
});
