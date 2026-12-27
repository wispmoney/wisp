import type {Page} from '@playwright/test';

import {HOME_NOW, paid} from '../../data/home-bank-data.data';
import {manyMarkets, withRows} from '../../data/spending-bank-data.data';
import {expect, test} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {skipClock} from '../../utils/clock';
import {boxOf, wheelPage} from '../../utils/layout';
import {chooseCurrencyElsewhere} from '../../utils/reporting-currency';
import {type BankData, categorySpent, countedThrough, openTrends} from '../../utils/trends';

test.use({timezoneId: 'Europe/Amsterdam'});

const GROCERIES = '/trends/categories/GROCERIES';
const LATER_DAY_LIST = /\/bank-transactions\?.*2026-11-05/;

async function openBeforeLaterDay(page: Page, bankData: BankData) {
  await page.setViewportSize({width: 390, height: 844});
  await bankData(
    withRows(
      manyMarkets(),
      paid('2026-11-05', '-400.00', 'Example Newcomer', 'GROCERIES'),
      paid('2026-11-05', '-300.00', 'Example Second Newcomer', 'GROCERIES'),
    ),
  );
  await page.clock.install({time: HOME_NOW});
  const counted = await countedThrough(page, '2026-11-04');
  await page.goto(GROCERIES);
  const transactions = page.getByRole('region', {name: 'Transactions'});
  const rows = transactions.getByRole('listitem');
  await expect(rows).toHaveCount(50);
  await wheelPage(page.getByRole('main'), 3000);
  await expect(rows).toHaveCount(100);
  const countLaterDay = async () => {
    counted.through = '2026-11-05';
    await skipClock(page, 31_000);
  };
  return {transactions, rows, countLaterDay};
}

test('when a later day is counted, the payment being read keeps its place and its focus in a list of two pages, while the new ones load and once they are there', async ({
  page,
  bankData,
}) => {
  const {transactions, rows, countLaterDay} = await openBeforeLaterDay(page, bankData);
  const read = transactions.getByRole('link', {name: /^Example Market 077/});
  await read.focus();
  const place = await boxOf(read);
  const next = await holdRequests(page, LATER_DAY_LIST);
  try {
    await countLaterDay();
    await expect.poll(() => next.held.length).toBeGreaterThan(0);
    await expect(rows).toHaveCount(100);
    await expect(read).toBeFocused();
    expect((await boxOf(read)).y).toBeCloseTo(place.y, 0);
  } finally {
    next();
  }
  await expect(rows.first()).toContainText('Newcomer');
  await expect(rows).toHaveCount(100);
  await expect(read).toBeFocused();
  await expect.poll(async () => (await boxOf(read)).y).toBeCloseTo(place.y, 0);
});

test('scrolling to the end while a later day’s transactions load asks for no further page until they are there, and then goes on', async ({
  page,
  bankData,
}) => {
  const {rows, countLaterDay} = await openBeforeLaterDay(page, bankData);
  const next = await holdRequests(page, LATER_DAY_LIST);
  try {
    await countLaterDay();
    await expect.poll(() => next.held.length).toBeGreaterThan(0);
    await wheelPage(page.getByRole('main'), 6000);
    await expect(rows.last()).toBeInViewport();
    await nextFrames(page);
    await expect(rows).toHaveCount(100);
  } finally {
    next();
  }
  await expect(rows).toHaveCount(133);
  await expect(rows.first()).toContainText('Newcomer');
});

test('transactions of a later day that cannot load leave the earlier ones under a line that says so, and Try again brings the new ones', async ({
  page,
  bankData,
}) => {
  const {transactions, rows, countLaterDay} = await openBeforeLaterDay(page, bankData);
  let failing = true;
  await rateLimited(page, LATER_DAY_LIST, {when: () => failing});
  await countLaterDay();
  const line = transactions.getByRole('alert');
  await expect(line).toHaveText("Couldn't update transactions.");
  await wheelPage(page.getByRole('main'), 6000);
  await expect(rows.last()).toBeInViewport();
  await nextFrames(page);
  await expect(rows).toHaveCount(100);
  await expect(line).toHaveCount(1);
  failing = false;
  await transactions.getByRole('button', {name: 'Try again'}).click();
  await expect(rows.first()).toContainText('Newcomer');
  await expect(line).toHaveCount(0);
});

test('merchants and transactions load while the main currency cannot, and stay on the page once it is known', async ({
  page,
  context,
  bankData,
}) => {
  let failing = true;
  await rateLimited(page, '**/reporting-currency', {when: () => failing});
  await openTrends(page, bankData, manyMarkets(), GROCERIES);
  const merchants = page.getByRole('region', {name: 'Top merchants'}).getByRole('listitem');
  const rows = page.getByRole('region', {name: 'Transactions'}).getByRole('listitem');
  await expect(merchants).toHaveCount(6);
  await expect(rows).toHaveCount(50);
  const lists = await holdRequests(page, /\/(merchants|bank-transactions)\?/);
  try {
    failing = false;
    const known = page.waitForResponse('**/reporting-currency');
    await context.setOffline(true);
    await context.setOffline(false);
    expect((await known).status()).toBe(200);
    await nextFrames(page);
    await expect(merchants).toHaveCount(6);
    await expect(rows).toHaveCount(50);
  } finally {
    lists();
  }
});

test('after a later day is counted, a main currency chosen elsewhere shows no transactions until those with its amounts are there', async ({
  page,
  bankData,
}) => {
  const data = manyMarkets();
  const [account] = data.accounts;
  account.transactions = account.transactions!.map((row) => ({
    ...row,
    instructedAmount: row.amount.replace('-', ''),
    instructedCurrency: 'USD',
  }));
  await bankData(data);
  await page.clock.install({time: HOME_NOW});
  const counted = await countedThrough(page, '2026-11-04');
  await page.goto(GROCERIES);
  const {amount} = categorySpent(page);
  const transactions = page.getByRole('region', {name: 'Transactions'});
  const rows = transactions.getByRole('listitem');
  await expect(rows).toHaveCount(50);
  const later = page.waitForResponse(/\/bank-transactions\?.*2026-11-05/);
  counted.through = '2026-11-05';
  await skipClock(page, 31_000);
  await later;
  await expect(amount).toContainText('€');

  const next = await holdRequests(page, '**/bank-transactions?**');
  try {
    expect((await chooseCurrencyElsewhere(page, 'USD')).status()).toBe(200);
    await bankData({accounts: [{name: 'Example Later Account', balance: '1.00'}]});
    await skipClock(page, 5 * 60_000 + 1_000);
    await expect(amount).toContainText('$');
    await expect(transactions.getByText('Loading transactions')).toBeVisible();
    await expect(rows).toHaveCount(0);
  } finally {
    next();
  }
  await expect(rows).toHaveCount(50);
});
