import type {Page} from '@playwright/test';

import {TODAY, shopRow} from '../../data/test-bank-data.data';
import {categorizeWalk, expect, test, transactionList} from '../../fixtures';
import {errorReply, holdRequests, loseReplies, rateLimited} from '../../utils/api-mocks';
import {expectLockedOnPausedClock, pauseInstalledClock} from '../../utils/clock';
import {animationsSettled, atLargeText, boxOf, layoutShifts} from '../../utils/layout';
import {dropNextStepBack, slowStepsBack} from '../../utils/slow-history';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {pressUntil} from '../../utils/transaction-category';
import {REFUSED} from '../../utils/transaction-correction';

const EVERY = /\/bank-transactions\?.*pageSize(\]|%5D)=100/;
const REVIEW_COUNTS = '**/bank-transactions/review-counts';
const SAVE = '**/bank-transactions/bulk-category';
const NOT_SAVED = "Couldn't save the transaction category. Try again.";
const NOT_CONFIRMED = "Couldn't confirm whether the change was saved. Try again.";

test.beforeEach(async ({page, bankData}) => {
  const row = (index: number, bookingDate: string, description: string) =>
    shopRow(index, bookingDate, {
      description,
      category: 'NEEDS_REVIEW',
      categorySuggestions: ['GROCERIES', 'EATING_OUT'],
    });
  await bankData({
    accounts: [
      {
        transactions: [
          row(0, '2026-11-10', 'Example Market'),
          row(1, '2026-11-09', 'Example Market'),
          row(2, '2026-11-08', 'City Transit'),
        ],
      },
    ],
  });
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 390, height: 844});
});

async function openWalk(page: Page) {
  await page.goto('/transactions?uncategorized=true&oneByOne=true');
  const walk = categorizeWalk(page);
  await expect(walk.merchant('Example Market')).toBeVisible();
  await animationsSettled(walk.root);
  return walk;
}

type Walk = ReturnType<typeof categorizeWalk>;

const placesOf = (walk: Walk) =>
  Promise.all(
    [
      walk.header,
      walk.amount,
      walk.payments,
      walk.onTop(/^Groceries/),
      walk.onTop(/^Eating out/),
      walk.allCategories,
      walk.previous,
      walk.skip.or(walk.next),
    ].map(boxOf),
  );

for (const width of [320, 390, 1440])
  test(`at ${width}px, saving and a failed save stand on the pressed category, move nothing, and a second press saves`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: width === 1440 ? 900 : 844});
    const walk = await openWalk(page);
    await errorReply(page, SAVE, {...REFUSED, times: 2});
    const release = await holdRequests(page, SAVE, {times: 1});
    const groceries = walk.onTop(/^Groceries/);
    const failing = async () => {
      const before = await placesOf(walk);
      await groceries.click();
      await expect(groceries).toContainText(NOT_SAVED);
      await expect(walk.root.getByRole('alert')).toHaveText(NOT_SAVED);
      expect(layoutShifts(before, await placesOf(walk))).toEqual([]);
    };
    const before = await placesOf(walk);
    try {
      await groceries.click();
      await expect(walk.root.getByRole('status')).toHaveText('Saving…');
      await expect(groceries.locator('[data-saving]')).toBeVisible();
      await expect(walk.onTop(/^Eating out/)).toHaveAttribute('aria-disabled', 'true');
      expect(layoutShifts(before, await placesOf(walk))).toEqual([]);
    } finally {
      release();
    }
    await expect(groceries).toContainText(NOT_SAVED);
    expect(layoutShifts(before, await placesOf(walk))).toEqual([]);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await atLargeText(page, async () => {
      await pressUntil(walk.skip, walk.merchant('City Transit'));
      await pressUntil(walk.previous, walk.merchant('Example Market'));
      await animationsSettled(walk.root);
      await expect(groceries).toHaveText(/^Groceries1?$/);
      await failing();
    });
    await groceries.click();
    await expect(walk.merchant('City Transit')).toBeVisible();
  });

test('a save that fails while Categorize is closing is told once in a notice', async ({page}) => {
  await page.goto('/transactions?uncategorized=true');
  await transactionList(page).categorize.click();
  const walk = categorizeWalk(page);
  await expect(walk.merchant('Example Market')).toBeVisible();
  await errorReply(page, SAVE, REFUSED);
  const release = await holdRequests(page, SAVE);
  await slowStepsBack(page);
  try {
    await walk.onTop(/^Groceries/).click();
    await expect.poll(() => release.held.length).toBe(1);
    await walk.close.click();
  } finally {
    release();
  }
  await expect(toasts(page)).toContainText(NOT_SAVED);
  await expect(walk.root).toBeHidden();
  expect(await countAfterToasts(page, toasts(page))).toBe(1);
});

test('a save that fails while a step back that Close asked for never comes stays on its category, and no other one can be chosen before', async ({
  page,
}) => {
  await page.clock.install({time: TODAY});
  await page.goto('/transactions?uncategorized=true');
  await transactionList(page).categorize.click();
  const walk = categorizeWalk(page);
  await expect(walk.merchant('Example Market')).toBeVisible();
  await animationsSettled(walk.root);
  await errorReply(page, SAVE, REFUSED);
  const release = await holdRequests(page, SAVE);
  await dropNextStepBack(page);
  await pauseInstalledClock(page);
  const answered = page.waitForResponse(SAVE);
  try {
    await walk.onTop(/^Groceries/).click();
    await expect.poll(() => release.held.length).toBe(1);
    await walk.close.click();
  } finally {
    release();
  }
  await (await answered).finished();
  await expectLockedOnPausedClock(page, walk.onTop(/^Eating out/), 'aria-disabled');
  await walk.onTop(/^Eating out/).press('Enter');
  await page.clock.runFor(1_000);
  await page.clock.resume();
  await expect(walk.root.getByRole('alert')).toHaveText(NOT_SAVED);
  expect(release.held).toHaveLength(1);
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
});

test('a save refused for too many requests says how long to wait', async ({page}) => {
  const walk = await openWalk(page);
  await rateLimited(page, SAVE, {times: 1});
  await walk.onTop(/^Eating out/).click();
  await expect(walk.root.getByRole('alert')).toHaveText('Too many requests. Wait 30 seconds.');
});

test('a step whose ticks under "Already in" take it past 500 payments has room for what a save leaves over', async ({
  page,
  bankData,
}) => {
  test.slow();
  await page.setViewportSize({width: 320, height: 844});
  const day = '2026-11-08';
  const more = {description: 'Example Bulk', categorySuggestions: ['GROCERIES' as const]};
  const open = Array.from({length: 500}, (_, index) =>
    shopRow(10 + index, day, {...more, category: 'NEEDS_REVIEW'}),
  );
  const filed = shopRow(600, day, {...more, category: 'SHOPPING'});
  await bankData({accounts: [{transactions: open.slice(0, 300)}]});
  await bankData({accounts: [{transactions: [...open.slice(300), filed]}]});
  await page.goto('/transactions?uncategorized=true&oneByOne=true');
  const walk = categorizeWalk(page);
  await walk.payments.click();
  await walk.alreadyIn('Shopping').getByRole('checkbox').click();
  await walk.payments.click();
  await expect(walk.payments).toHaveText('501 payments');
  await animationsSettled(walk.root);
  await rateLimited(page, SAVE, {
    times: 1,
    when: (request) =>
      (request.postDataJSON() as {transactionIds: string[]}).transactionIds.length === 1,
  });
  const before = await boxOf(walk.allCategories);
  const groceries = walk.onTop(/^Groceries/);
  await groceries.click();
  await expect(groceries).toContainText(
    "Couldn't categorize 1 of 501 payments. Try again in about 30 seconds.",
  );
  expect(await boxOf(walk.allCategories)).toEqual(before);
});

test('an unconfirmed save fixes the ticks and the choice, a second press sends the same save, and an unconfirmed change can be put back', async ({
  page,
}) => {
  const walk = await openWalk(page);
  const lost = await loseReplies(page, SAVE, {times: 2});
  await walk.payments.click();
  await walk.onTop(/^Groceries/).click();
  await expect(walk.root.getByRole('alert')).toHaveText(NOT_CONFIRMED);
  await expect(walk.root.getByRole('checkbox').first()).toBeDisabled();
  await expect(walk.onTop(/^Eating out/)).toHaveAttribute('aria-disabled', 'true');
  await expect(walk.allCategories).toHaveCSS('opacity', '0.5');
  await expect(walk.allCategories).toBeDisabled();
  const again = page.waitForResponse((response) => response.url().endsWith('/bulk-category'));
  await walk.onTop(/^Groceries/).click();
  expect((await again).request().postDataJSON()).toEqual(lost[0].postDataJSON());
  await expect(walk.merchant('City Transit')).toBeVisible();

  await loseReplies(page, SAVE, {times: 2});
  await pressUntil(walk.previous, walk.merchant('Example Market'));
  await walk.onTop(/^Eating out/).click();
  await expect(walk.root.getByRole('alert')).toHaveText(NOT_CONFIRMED);
  await pressUntil(walk.next, walk.merchant('City Transit'));
  await pressUntil(walk.previous, walk.merchant('Example Market'));
  const back = page.waitForResponse((response) => response.url().endsWith('/bulk-category'));
  await walk.onTop(/^Groceries/).click();
  expect((await back).request().postDataJSON()).toMatchObject({
    category: 'GROCERIES',
    transactionIds: (lost[0].postDataJSON() as {transactionIds: string[]}).transactionIds,
  });
  await expect(walk.merchant('City Transit')).toBeVisible();
});

test('the end says which payments it could not confirm, and names no category for them', async ({
  page,
}) => {
  const walk = await openWalk(page);
  await walk.onTop(/^Groceries/).click();
  await expect(walk.merchant('City Transit')).toBeVisible();
  await pressUntil(walk.previous, walk.merchant('Example Market'));
  await loseReplies(page, SAVE, {times: 2});
  await walk.onTop(/^Eating out/).click();
  await expect(walk.root.getByRole('alert')).toHaveText(NOT_CONFIRMED);
  await pressUntil(walk.next, walk.merchant('City Transit'));
  const end = walk.root.getByRole('heading', {name: '2 payments not confirmed', exact: true});
  await pressUntil(walk.skip, end);
  const unconfirmed = "Example MarketCouldn't confirm whether the change was saved · 2 payments";
  const places = walk.whereItWent.getByRole('listitem');
  await expect(places).toHaveText([/City Transit\s*Uncategorized/, unconfirmed]);
  await places.getByRole('button', {name: /City Transit/}).click();
  await walk.onTop(/^Groceries/).click();
  await expect(places).toHaveText([unconfirmed, /City Transit\s*Groceries/]);
  await expect(end).toBeVisible();
});

for (const [others, went, firstPress] of [
  ['skipped', 'Uncategorized', (walk: Walk) => walk.skip],
  ['categorized', 'Groceries', (walk: Walk) => walk.onTop(/^Groceries/)],
] as const)
  test(`beside ${others} payments, the end counts the one it could not confirm`, async ({page}) => {
    const walk = await openWalk(page);
    await firstPress(walk).click();
    await expect(walk.merchant('City Transit')).toBeVisible();
    await loseReplies(page, SAVE, {times: 2});
    await pressUntil(
      walk.onTop(/^Groceries/),
      walk.root.getByRole('alert').filter({hasText: NOT_CONFIRMED}),
    );
    const end = walk.root.getByRole('heading', {name: '1 payment not confirmed', exact: true});
    await pressUntil(walk.skip, end);
    const places = walk.whereItWent.getByRole('listitem');
    await expect(places).toHaveCount(2);
    await expect(places.filter({hasText: 'Example Market'})).toHaveText(
      new RegExp(`${went} · 2 payments$`),
    );
    await expect(places.filter({hasText: 'City Transit'})).toHaveText(
      /Couldn't confirm whether the change was saved$/,
    );
  });

test('a save sent again and refused leaves its payments in the category they had', async ({
  page,
}) => {
  const walk = await openWalk(page);
  await walk.onTop(/^Groceries/).click();
  await expect(walk.merchant('City Transit')).toBeVisible();
  await pressUntil(walk.previous, walk.merchant('Example Market'));
  await loseReplies(page, SAVE, {arrives: false, times: 2});
  await walk.onTop(/^Eating out/).click();
  await expect(walk.root.getByRole('alert')).toHaveText(NOT_CONFIRMED);
  await errorReply(page, SAVE, {...REFUSED, times: 1});
  await walk.onTop(/^Eating out/).click();
  await expect(walk.root.getByRole('alert')).toHaveText(NOT_SAVED);
  await pressUntil(walk.next, walk.merchant('City Transit'));
  await walk.onTop(/^Groceries/).click();
  await expect(walk.root.getByRole('heading', {name: 'All done'})).toBeVisible();
  await expect(walk.whereItWent.getByRole('listitem')).toHaveText([
    /Example Market\s*Groceries · 2 payments/,
    /City Transit\s*Groceries/,
  ]);
});

for (const {outcome, answer, message} of [
  {
    outcome: 'is refused',
    answer: (page: Page) => errorReply(page, SAVE, {...REFUSED, times: 1}),
    message: NOT_SAVED,
  },
  {
    outcome: 'gets no reply',
    answer: (page: Page) => loseReplies(page, SAVE, {arrives: false, times: 2}),
    message: "Couldn't confirm whether the change was saved. Check it before you try again.",
  },
])
  test(`a save that ${outcome} after Categorize was closed says so once, and Categorize opens clean`, async ({
    page,
  }) => {
    await page.goto('/transactions?uncategorized=true');
    const {categorize} = transactionList(page);
    await categorize.click();
    const walk = categorizeWalk(page);
    await expect(walk.merchant('Example Market')).toBeVisible();
    await answer(page);
    const release = await holdRequests(page, SAVE, {times: 1});
    try {
      await walk.onTop(/^Groceries/).click();
      await expect.poll(() => release.held.length).toBe(1);
      await walk.close.click();
      await expect(walk.root).toHaveCount(0);
    } finally {
      release();
    }
    await expect(toasts(page)).toContainText(message);
    expect(await countAfterToasts(page, toasts(page))).toBe(1);
    await categorize.click();
    await expect(walk.merchant('Example Market')).toBeVisible();
    await expect(walk.left).toHaveText('3 payments left');
    await expect(walk.root.getByRole('alert')).toBeEmpty();
    await expect(walk.onTop(/^Groceries/)).not.toHaveAttribute('aria-disabled');
  });

test('a list that fails to load says why and offers Try again, and one that fails at the end keeps what was done', async ({
  page,
}) => {
  test.slow();
  let failing = true;
  await errorReply(page, EVERY, {when: () => failing});
  await page.goto('/transactions?uncategorized=true&oneByOne=true');
  const walk = categorizeWalk(page);
  const failed = walk.root.getByRole('heading', {
    name: "Couldn't load the transactions to categorize",
  });
  await expect(failed).toBeVisible({timeout: 15_000});
  await expect(walk.root).toContainText('Something went wrong on our side.');
  failing = false;
  await walk.root.getByRole('button', {name: 'Try again'}).click();
  await walk.onTop(/^Groceries/).click();
  await expect(walk.merchant('City Transit')).toBeVisible();
  await rateLimited(page, EVERY, {times: 1});
  const notRead = walk.root.getByText("Couldn't load the transactions to categorize");
  await pressUntil(walk.skip, notRead);
  await expect(walk.whereItWent).toContainText('Groceries · 2 payments');
  await expect(walk.finish).toBeVisible();
  await walk.root.getByRole('button', {name: 'Try again'}).click();
  await expect(notRead).toHaveCount(0);
  await expect(walk.root.getByRole('heading', {name: '1 payment skipped'})).toBeVisible();
  await expect(walk.whereItWent).toContainText('Groceries · 2 payments');
});

test('offline, no category can be pressed and the reason stands in words, while Skip, Previous and Close work', async ({
  page,
  context,
}) => {
  const walk = await openWalk(page);
  const before = await placesOf(walk);
  await context.setOffline(true);
  await expect(walk.header).toContainText('Offline · Connect to save');
  await expect(walk.onTop(/^Groceries/)).toHaveAttribute('aria-disabled', 'true');
  expect(layoutShifts(before, await placesOf(walk))).toEqual([]);
  await pressUntil(walk.skip, walk.merchant('City Transit'));
  await pressUntil(walk.previous, walk.merchant('Example Market'));
  await pressUntil(walk.next, walk.merchant('City Transit'));
  await pressUntil(walk.skip, walk.root.getByRole('heading', {name: '3 payments skipped'}));
  await expect(walk.root.getByText("You're offline")).toBeVisible();
  await expect(walk.whereItWent.getByRole('listitem')).toHaveCount(2);
  await pressUntil(walk.previous, walk.merchant('City Transit'));
  await pressUntil(walk.previous, walk.merchant('Example Market'));
  await context.setOffline(false);
  await expect(walk.onTop(/^Groceries/)).not.toHaveAttribute('aria-disabled');
  await walk.close.click();
  await expect(walk.root).toHaveCount(0);
});

test('Categorize works on every uncategorized payment also when their count can’t be loaded and a search finds nothing', async ({
  page,
}) => {
  await rateLimited(page, REVIEW_COUNTS);
  await page.goto('/transactions?uncategorized=true');
  const {rows, categorize} = transactionList(page);
  await expect(rows).toHaveCount(3);
  await expect(categorize).toBeVisible();
  await page.goto('/transactions?uncategorized=true&search=Example+Unknown');
  await expect(transactionList(page).noMatches).toContainText('No matches for "Example Unknown"');
  await categorize.click();
  await expect(categorizeWalk(page).merchant('Example Market')).toBeVisible();
});

test('Categorize goes once nothing is left, comes back when the count can’t be read again, and then says all is done', async ({
  page,
  context,
}) => {
  const walk = await openWalk(page);
  const {categorize} = transactionList(page);
  const allDone = walk.root.getByRole('heading', {name: 'All done'});
  await walk.onTop(/^Groceries/).click();
  await expect(walk.merchant('City Transit')).toBeVisible();
  await pressUntil(walk.onTop(/^Groceries/), allDone);
  await walk.finish.click();
  await expect(walk.root).toHaveCount(0);
  await expect(categorize).toBeHidden();

  await rateLimited(page, REVIEW_COUNTS);
  await context.setOffline(true);
  await context.setOffline(false);
  await categorize.click();
  await expect(allDone).toBeVisible();
});
