import type {Locator, Page} from '@playwright/test';

import {HOME_NOW, paid} from '../../data/home-bank-data.data';
import {manyMarkets} from '../../data/spending-bank-data.data';
import {expect, test} from '../../fixtures';
import {transactionList} from '../../parts/transaction-list';
import {holdRequests} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {pauseInstalledClock, skipClock} from '../../utils/clock';
import {boxOf, expectLoaded, pageScroller, wheelPage} from '../../utils/layout';
import {refocus} from '../../utils/saved-data';
import type {BankData} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const LIST = /\/bank-transactions\?/;
const MERCHANTS = /\/merchants\/ranking\?/;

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

async function openMerchants(page: Page, bankData: BankData) {
  await page.setViewportSize({width: 1440, height: 844});
  await bankData(manyMarkets());
  await page.clock.install({time: HOME_NOW});
  await page.goto('/trends?interval=year&period=2026-01-01&by=merchant');
  const list = page.locator('[data-side-scroller]');
  const rows = list.getByRole('listitem');
  await expect(rows.nth(20)).toBeAttached();
  await expectLoaded(page);
  const topOf = (row: Locator) =>
    row.evaluate(
      (element) =>
        element.getBoundingClientRect().top -
        element.closest('[data-side-scroller]')!.getBoundingClientRect().top,
    );
  const scrollList = async (by: number) => {
    await list.hover();
    await page.mouse.wheel(0, by);
    await expect.poll(() => list.evaluate((area) => area.firstElementChild!.scrollTop)).toBe(by);
    const at = await rows.evaluateAll((all) => {
      const area = all[0].closest('[data-side-scroller]')!.firstElementChild!;
      const edge =
        area.getBoundingClientRect().top +
        (parseFloat(getComputedStyle(area).scrollPaddingTop) || 0);
      return all.findIndex((row) => row.getBoundingClientRect().top >= edge);
    });
    const nameOf = async (row: number) =>
      /Example Market \d+/.exec(await rows.nth(row).innerText())![0];
    return {cut: await nameOf(at - 1), first: await nameOf(at), next: await nameOf(at + 1)};
  };
  const becomesLargest = async (name: string) => {
    await bankData({
      syncedAt: HOME_NOW.toISOString(),
      accounts: [{transactions: [paid('2026-11-04', '-90000.00', name, 'GROCERIES')]}],
    });
    const next = await holdRequests(page, MERCHANTS);
    await skipClock(page, 61_000);
    await refocus(page);
    await expect.poll(() => next.held.length).toBeGreaterThan(0);
    return next;
  };
  return {rows, topOf, scrollList, becomesLargest};
}

test('at the top of the merchants in Trends, a new largest one is shown at once', async ({
  page,
  bankData,
}) => {
  const {rows, becomesLargest} = await openMerchants(page, bankData);
  (await becomesLargest('Example Newcomer'))();
  const newcomer = rows.filter({hasText: 'Example Newcomer'});
  await expect(newcomer).toBeAttached();
  await expect(newcomer).toBeInViewport({ratio: 1});
});

for (const {where, by, leaves, stays} of [
  {where: 'at the top of the list in view', by: 700, leaves: 'first', stays: 'next'},
  {where: 'half scrolled out of view', by: 680, leaves: 'cut', stays: 'first'},
] as const)
  test(`a merchant ${where} that becomes the largest leaves without taking the reader along`, async ({
    page,
    bankData,
    browserName,
  }) => {
    test.skip(
      browserName !== 'webkit',
      'Other browsers choose what they keep in place themselves.',
    );
    const {rows, topOf, scrollList, becomesLargest} = await openMerchants(page, bankData);
    const names = await scrollList(by);
    const read = rows.filter({hasText: names[stays]});
    const top = await topOf(read);
    (await becomesLargest(names[leaves]))();
    await expect(rows.first()).toContainText(names[leaves]);
    await nextFrames(page);
    expect(await topOf(read)).toBeCloseTo(top, 0);
  });

async function wheelTurns(page: Page) {
  const turned = await page.evaluateHandle(() => {
    const seen = {count: 0};
    window.addEventListener('wheel', () => (seen.count += 1));
    return seen;
  });
  const count = () => turned.evaluate((seen) => seen.count);
  return async (by: number) => {
    const before = await count();
    await page.mouse.wheel(0, by);
    await expect.poll(count).toBeGreaterThan(before);
  };
}

test('a list at rest keeps its place while the wheel turns over the page around it', async ({
  page,
  bankData,
}) => {
  const {rows, topOf, scrollList, becomesLargest} = await openMerchants(page, bankData);
  const read = rows.filter({hasText: (await scrollList(700)).first});
  const top = await topOf(read);
  const arrive = await becomesLargest('Example Newcomer');
  await pauseInstalledClock(page);
  await page.getByRole('heading', {level: 1}).hover();
  await (
    await wheelTurns(page)
  )(60);
  arrive();
  await expect
    .poll(async () => {
      await page.clock.runFor(1);
      return rows.filter({hasText: 'Example Newcomer'}).count();
    })
    .toBe(1);
  expect(await topOf(read)).toBeCloseTo(top, 0);
});

test('a list that was just scrolled keeps its place again while the wheel turns on over the page', async ({
  page,
  bankData,
}) => {
  const {rows, topOf, scrollList, becomesLargest} = await openMerchants(page, bankData);
  const read = rows.filter({hasText: (await scrollList(700)).next});
  const before = await topOf(read);
  const arrive = await becomesLargest('Example Newcomer');
  await pauseInstalledClock(page);
  const turn = await wheelTurns(page);
  await turn(20);
  await expect.poll(async () => before - (await topOf(read))).toBeCloseTo(20, 0);
  const top = await topOf(read);
  await page.getByRole('heading', {level: 1}).hover();
  for (let tenth = 0; tenth < 10; tenth++) {
    await turn(10);
    await page.clock.runFor(100);
  }
  arrive();
  await expect
    .poll(async () => {
      await page.clock.runFor(1);
      return rows.filter({hasText: 'Example Newcomer'}).count();
    })
    .toBe(1);
  expect(await topOf(read)).toBeCloseTo(top, 0);
});

test('a payment that arrives in the day being read leaves the first row where it is', async ({
  page,
  bankData,
  browserName,
}) => {
  test.skip(browserName !== 'webkit', 'Other browsers choose what they keep in place themselves.');
  const {rows, askAgain} = await openTransactions(page, bankData);
  const day = page.getByRole('region', {name: /15 September/}).getByRole('listitem');
  const first = /Example Market \d+/.exec((await day.first().textContent())!)![0];
  const read = rows.filter({hasText: first});
  const edge = await pageScroller(page).evaluate(
    (scroller) =>
      scroller.getBoundingClientRect().top +
      (parseFloat(getComputedStyle(scroller).scrollPaddingTop) || 0),
  );
  await wheelPage(page.getByRole('main'), Math.round((await boxOf(read)).y - edge - 4));
  const {y} = await boxOf(read);
  await bankData({
    syncedAt: HOME_NOW.toISOString(),
    accounts: [{transactions: [paid('2026-09-15', '-500.00', 'Example Newcomer', 'GROCERIES')]}],
  });
  (await askAgain())();
  await expect(day.first()).toContainText('Example Newcomer');
  await nextFrames(page);
  expect((await boxOf(read)).y).toBeCloseTo(y, 0);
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
