import type {Locator, Page} from '@playwright/test';

import {HOME_NOW, paid} from '../../data/home-bank-data.data';
import {manyMarkets} from '../../data/spending-bank-data.data';
import {expect, test} from '../../fixtures';
import {transactionList} from '../../parts/transaction-list';
import {holdRequests} from '../../utils/api-mocks';
import {pauseInstalledClock, skipClock} from '../../utils/clock';
import {boxOf, expectLoaded, pageScroller, wheelPage} from '../../utils/layout';
import {refocus} from '../../utils/saved-data';
import type {BankData} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const LIST = /\/bank-transactions\?/;

const scrolled = (page: Page) => pageScroller(page).evaluate((scroller) => scroller.scrollTop);

const firstInView = async (rows: Locator) => {
  const at = await rows.evaluateAll((all) =>
    all.findIndex((row) => row.getBoundingClientRect().top > 250),
  );
  return rows.nth(at).innerText();
};

async function followsWheel(page: Page, read: Locator, browserName: string) {
  const top = await scrolled(page);
  const {y} = await boxOf(read);
  // Safari: a corrected scroll position stops a page that still glides, so only the page follows the wheel there.
  return browserName === 'webkit'
    ? async () => (await scrolled(page)) - top
    : async () => y - (await boxOf(read)).y;
}

async function openTransactions(page: Page, bankData: BankData) {
  await bankData(manyMarkets());
  await page.clock.install({time: HOME_NOW});
  await page.goto('/transactions');
  const {rows} = transactionList(page);
  await expect(rows).not.toHaveCount(0);
  const twoPaymentsArrive = () =>
    bankData({
      syncedAt: HOME_NOW.toISOString(),
      accounts: [
        {
          transactions: [
            paid('2026-11-04', '-400.00', 'Example Newcomer', 'GROCERIES'),
            paid('2026-11-04', '-300.00', 'Example Second Newcomer', 'GROCERIES'),
          ],
        },
      ],
    });
  const askAgain = async () => {
    const next = await holdRequests(page, LIST);
    await skipClock(page, 61_000);
    await refocus(page);
    await expect.poll(() => next.held.length).toBeGreaterThan(0);
    return next;
  };
  return {rows, twoPaymentsArrive, askAgain};
}

for (const {width, isTouch} of [
  {width: 1440, isTouch: false},
  {width: 390, isTouch: false},
  {width: 390, isTouch: true},
])
  test.describe(`at ${width}px${isTouch ? ' on a touch screen' : ''}`, () => {
    test.use({viewport: {width, height: 844}, hasTouch: isTouch});

    test('payments that arrive above the one being read leave it, and the focus, where they are', async ({
      page,
      bankData,
    }) => {
      const {rows, twoPaymentsArrive, askAgain} = await openTransactions(page, bankData);
      await wheelPage(page.getByRole('main'), 500);
      const name = /Example [^\n]+/.exec(await firstInView(rows))![0];
      const read = rows.filter({hasText: name}).first();
      const control = read.getByRole('button').first();
      await control.focus();
      const place = await boxOf(read);
      await twoPaymentsArrive();
      (await askAgain())();
      await expect(rows.filter({hasText: 'Newcomer'})).toHaveCount(2);
      await expect.poll(async () => (await boxOf(read)).y).toBeCloseTo(place.y, 0);
      await expect(control).toBeFocused();
    });
  });

test('at the top of the merchants in Trends, a new largest one is shown at once', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 844});
  await bankData(manyMarkets());
  await page.clock.install({time: HOME_NOW});
  await page.goto('/trends?interval=year&period=2026-01-01&by=merchant');
  const list = page.locator('[data-side-scroller]');
  await expect(list.getByRole('listitem').nth(20)).toBeAttached();
  await expectLoaded(page);
  await bankData({
    syncedAt: HOME_NOW.toISOString(),
    accounts: [{transactions: [paid('2026-11-04', '-90000.00', 'Example Newcomer', 'GROCERIES')]}],
  });
  await skipClock(page, 61_000);
  await refocus(page);
  const newcomer = list.getByRole('listitem').filter({hasText: 'Example Newcomer'});
  await expect(newcomer).toBeAttached();
  await expect(newcomer).toBeInViewport({ratio: 1});
});

test('payments that arrive above between two turns of the wheel never throw the reader', async ({
  page,
  bankData,
  browserName,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const {rows, twoPaymentsArrive, askAgain} = await openTransactions(page, bankData);
  await wheelPage(page.getByRole('main'), 500);
  const name = /Example [^\n]+/.exec(await firstInView(rows))![0];
  const read = rows.filter({hasText: name}).first();
  const followed = await followsWheel(page, read, browserName);
  await twoPaymentsArrive();
  const next = await askAgain();
  await pauseInstalledClock(page);
  await page.mouse.wheel(0, 60);
  await expect.poll(() => followed()).toBeCloseTo(60, 0);
  next();
  await expect
    .poll(async () => {
      await page.clock.runFor(1);
      return rows.filter({hasText: 'Newcomer'}).count();
    })
    .toBe(2);
  await page.mouse.wheel(0, 60);
  await expect.poll(() => followed()).toBeCloseTo(120, 0);
});
