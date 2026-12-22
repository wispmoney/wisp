import type {Page, Request} from '@playwright/test';
import type {BankTransactionCategoryUpdate} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  categorizeWalk,
  expect,
  selectionDock,
  test,
  transactionDetails,
} from '../../fixtures';
import {errorReply, holdRequests, loseConnection, loseReplies} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {skipClock} from '../../utils/clock';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import {countAfterToasts, setToastsPaused, toasts} from '../../utils/toasts';
import {
  FOLLOWED,
  MANUAL,
  NOW,
  REFUSED,
  UNCATEGORIZED,
  UNDO_URL,
  bakery,
  correctionUrl,
  dropConnectionAfter,
  impactUrl,
  openFirst,
  payment,
  places,
  reviewWithSecondTicked,
  row,
  stored,
} from '../../utils/transaction-correction';
import {chooseCategory, setInTotals} from '../../utils/transaction-details';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block', viewport: {width: 1280, height: 900}});

const MINUTE = 60_000;
const NO_LONGER_UNDOABLE = "This change can't be undone any more.";
const UNCONFIRMED = "Can't reach Wisp to check whether the change was saved.";
const BULK_UNCONFIRMED = "Couldn't confirm whether the change was saved";
const LEAVE_OUT_URL = '**/bank-transactions/bulk-left-out-of-totals';
const BEFORE = [UNCATEGORIZED, UNCATEGORIZED];

const sendAgain = (page: Page, request: Request) =>
  page.request.patch(request.url(), {
    headers: APP_ORIGIN_HEADERS,
    data: request.postDataJSON() as BankTransactionCategoryUpdate,
  });

for (const {when, arrives} of [
  {when: 'only the answer to a correction is lost', arrives: true},
  {when: 'the connection drops before a correction arrives', arrives: false},
])
  test(`when ${when}, Wisp finds out by itself, and the change can be undone even if the first one lands later`, async ({
    page,
    bankData,
  }) => {
    const {ids, details} = await reviewWithSecondTicked(page, bankData);
    const lost = await loseReplies(page, correctionUrl(ids[0]), {times: 1, arrives});
    await details.button('Update 2 transactions').click();
    await expect(details.step).toHaveText('Transaction');
    await expect(details.root.getByRole('status')).toHaveText('2 transactions updated');
    expect(await stored(page, ids.slice(0, 2))).toEqual([MANUAL, FOLLOWED]);

    expect((await sendAgain(page, lost[0])).status()).toBe(200);
    await details.undo.click();
    await expect(details.root.getByRole('status')).toHaveText('Change undone');
    expect(await stored(page, ids.slice(0, 2))).toEqual(BEFORE);
  });

test('while Wisp cannot confirm a lost correction it only offers to check again, and the check finds it with its Undo', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  let failing = true;
  let wispAnswers = false;
  await loseConnection(page, correctionUrl(ids[0]), {when: () => failing});
  const lost = await loseReplies(page, correctionUrl(ids[0]), {times: 1});
  await loseConnection(page, '**/health', {when: () => !wispAnswers});
  const alert = details.root.getByRole('alert');
  const check = details.button("Couldn't confirm · Check again");
  await details.button('Update 2 transactions').click();
  await expect(alert).toHaveText(UNCONFIRMED);
  await expect(details.button('Offline · Connect to check')).toBeDisabled();
  await expect(details.button('Offline · Connect to check')).toHaveCSS('opacity', '1');
  wispAnswers = true;
  await page.evaluate(() => window.dispatchEvent(new Event('focus')));
  const failedCheck = page.waitForEvent('requestfailed', (request) =>
    request.url().endsWith('/category'),
  );
  await check.click();
  await failedCheck;
  await expect(check).toBeEnabled();
  await expect(alert).toHaveText(UNCONFIRMED);
  await expect(details.button(/Try again/)).toHaveCount(0);
  expect(await countAfterToasts(page, toasts(page))).toBe(0);

  failing = false;
  const checked = page.waitForRequest(correctionUrl(ids[0]));
  await check.click();
  expect((await checked).postDataJSON()).toEqual(lost[0].postDataJSON());
  await expect(details.step).toHaveText('Transaction');
  await details.undo.click();
  await expect(details.root.getByRole('status')).toHaveText('Change undone');
  expect(await stored(page, ids.slice(0, 2))).toEqual(BEFORE);
});

test('the message after saving counts the transactions that changed, not the ones ticked', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  const elsewhere = await page.request.patch(`${API_URL}/bank-transactions/${ids[1]}/category`, {
    headers: APP_ORIGIN_HEADERS,
    data: {category: 'GROCERIES'} satisfies BankTransactionCategoryUpdate,
  });
  expect(elsewhere.status()).toBe(200);
  await details.button('Update 2 transactions').click();
  await expect(details.root.getByRole('status')).toHaveText('1 transaction updated');
});

test('while a lost correction is unconfirmed its ticked rows stay as sent, so the check finds all of it', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  await loseReplies(page, correctionUrl(ids[0]), {times: 2});
  await details.button('Update 2 transactions').click();
  const check = details.button("Couldn't confirm · Check again");
  await expect(check).toBeVisible();
  const similar = details.similar.getByRole('checkbox', {name: /-€8\.10/});
  const {x, y, height} = await boxOf(similar);
  await page.mouse.click(x + height / 2, y + height / 2);
  const release = await holdRequests(page, correctionUrl(ids[0]));
  try {
    await check.click();
    await expect(details.button('Checking…')).toBeVisible();
    await expect(similar).toBeDisabled();
  } finally {
    release();
  }
  await expect(details.root.getByRole('status')).toHaveText('2 transactions updated');
  await details.undo.click();
  await expect(details.root.getByRole('status')).toHaveText('Change undone');
  expect(await stored(page, ids.slice(0, 2))).toEqual(BEFORE);
});

test('a correction found saved after a newer one took its Undo says how many transactions changed', async ({
  page,
  bankData,
}) => {
  const {ids, details} = await reviewWithSecondTicked(page, bankData);
  await loseReplies(page, correctionUrl(ids[0]), {times: 2});
  await details.button('Update 2 transactions').click();
  const check = details.button("Couldn't confirm · Check again");
  await expect(check).toBeVisible();
  const newer = await page.request.patch(`${API_URL}/bank-transactions/${ids[3]}/category`, {
    headers: APP_ORIGIN_HEADERS,
    data: {category: 'SHOPPING'} satisfies BankTransactionCategoryUpdate,
  });
  expect(newer.status()).toBe(200);
  await check.click();
  await expect(details.root.getByRole('status')).toHaveText('2 transactions updated');
  await expect(details.category).toContainText('2 updated');
  await expect(details.undo).toHaveCount(0);
});

test('saving the category a transaction already has by hand says that nothing changed', async ({
  page,
  bankData,
}) => {
  const {details} = await openFirst(page, bankData);
  await chooseCategory(page, 'Groceries');
  await details.update.click();
  await expect(details.root.getByRole('status')).toHaveText('1 transaction updated');
  await chooseCategory(page, 'Groceries');
  await details.update.click();
  await expect(details.root.getByRole('status')).toHaveText('No transactions changed');
  await expect(details.category).toContainText('No change');
});

test('an Undo whose answer is lost can be pressed again until the hour is over', async ({
  page,
  bankData,
}) => {
  const [first] = await bakery(page, bankData, {});
  await page.clock.install({time: new Date()});
  await page.goto('/transactions');
  await row(page, '-€12.40').open.click();
  const details = transactionDetails(page);
  await chooseCategory(page, 'Groceries');
  await details.update.click();
  await loseReplies(page, UNDO_URL, {times: 1, arrives: false});
  await details.undo.click();
  await expect(details.message).toHaveText("Couldn't confirm the undo. Press Undo again.");
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
  await skipClock(page, 58 * MINUTE);
  await expect(details.undo).toBeVisible();
  await skipClock(page, 3 * MINUTE);
  await expect(details.undo).toHaveCount(0);
  await expect(details.message).toHaveText(NO_LONGER_UNDOABLE);
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
  expect(await stored(page, [first])).toEqual([MANUAL]);
});

test('Undo goes an hour after the change was saved, also when Wisp confirmed it later, and says so without moving anything', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const [first] = await bakery(page, bankData, {});
  await page.clock.install({time: new Date()});
  await page.goto('/transactions');
  await row(page, '-€12.40').open.click();
  const details = transactionDetails(page);
  await chooseCategory(page, 'Groceries');
  let failing = true;
  await loseConnection(page, correctionUrl(first), {when: () => failing});
  await loseReplies(page, correctionUrl(first), {times: 1});
  await details.update.click();
  const check = details.button("Couldn't confirm · Check again");
  await expect(check).toBeVisible();
  await skipClock(page, 30 * MINUTE);
  failing = false;
  await check.click();
  await expect(details.undo).toBeVisible();

  await skipClock(page, 28 * MINUTE);
  await expect(details.undo).toBeVisible();
  await animationsSettled(details.root);
  const before = await places(details, details.close);
  await skipClock(page, 3 * MINUTE);
  await expect(details.undo).toHaveCount(0);
  await expect(details.message).toHaveText(NO_LONGER_UNDOABLE);
  await expect(details.root.getByRole('status')).toHaveText(NO_LONGER_UNDOABLE);
  expect(layoutShifts(before, await places(details, details.close))).toEqual([]);
  expect(await stored(page, [first])).toEqual([MANUAL]);
});

test('on a device whose clock is wrong, Undo stays for an hour', async ({page, bankData}) => {
  await bakery(page, bankData, {});
  await page.clock.install({time: new Date(Date.now() + 5 * 60 * MINUTE)});
  await page.goto('/transactions');
  await row(page, '-€12.40').open.click();
  const details = transactionDetails(page);
  await chooseCategory(page, 'Groceries');
  await details.update.click();
  await expect(details.undo).toBeVisible();
  await skipClock(page, 58 * MINUTE);
  await expect(details.undo).toBeVisible();
  await skipClock(page, 3 * MINUTE);
  await expect(details.undo).toHaveCount(0);
});

async function selectBakeryRows(page: Page) {
  for (const amount of ['-€12.40', '-€8.10']) await row(page, amount).select.click();
}

const leaveOut = (page: Page) =>
  selectionDock(page).root.getByRole('button', {name: 'Leave out'}).click();

async function readListAgain(page: Page) {
  const read = page.waitForResponse(/\/bank-transactions\?/);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', {bubbles: true})));
  await read;
}

const BULK_CHANGES = [
  {
    change: 'category',
    url: '**/bank-transactions/bulk-category',
    apply: async (page: Page) => {
      await selectionDock(page).category.click();
      await page.getByRole('option', {name: 'Groceries'}).click();
    },
    send: (page: Page) => page.getByRole('button', {name: 'Just these 2'}).click(),
    saved: 'Changed 1 to Groceries',
    locked: ['Change all 3'],
  },
  {
    change: 'tag',
    url: '**/bank-transactions/bulk-tag',
    apply: async () => {},
    send: async (page: Page) => {
      await selectionDock(page).tag.click();
      await page.getByRole('option', {name: 'Example trip'}).click();
    },
    saved: 'Tagged 1 with Example trip',
    locked: [],
  },
  {
    change: 'leaving out of totals',
    url: LEAVE_OUT_URL,
    apply: async () => {},
    send: leaveOut,
    saved: '1 left out of totals',
    locked: [],
  },
];

for (const {change, url, apply, send, saved, locked} of BULK_CHANGES)
  test(`a bulk ${change} whose answers are lost is not called unsaved, and Try again finds it and counts what it changed`, async ({
    page,
    bankData,
  }) => {
    await bakery(page, bankData, {
      category: 'GROCERIES',
      categoryStatus: 'COMPLETED',
      categorySource: 'MANUAL',
      leftOutOfTotals: true,
      tags: [{name: 'Example trip', color: 'blue'}],
    });
    await page.goto('/transactions');
    await selectBakeryRows(page);
    await apply(page);
    const lost = await loseReplies(page, url, {times: 2});
    await send(page);
    await expect(page.getByText(BULK_UNCONFIRMED)).toBeVisible();
    await setToastsPaused(page, true);
    expect(await countAfterToasts(page, page.getByText(/Couldn't/))).toBe(1);
    for (const name of locked) await expect(page.getByRole('button', {name})).toBeDisabled();
    await expect(page.getByText(/Nothing changed/)).toHaveCount(0);

    await readListAgain(page);
    await nextFrames(page);
    const again = page.waitForRequest(url);
    await send(page);
    expect((await again).postDataJSON()).toEqual(lost[0].postDataJSON());
    await expect(page.getByText(saved)).toBeVisible();
    await expect(page.getByText(BULK_UNCONFIRMED)).toHaveCount(0);
    await expect(selectionDock(page).root).toBeHidden();
  });

for (const {when, before, countAgain, retry} of [
  {
    when: 'afterwards',
    before: async () => {},
    countAgain: async (page: Page) => {
      await selectionDock(page).clear.click();
      await row(page, '-€12.40').open.click();
      await setInTotals(page, 'Count in totals');
      await selectBakeryRows(page);
    },
    retry: 'Try again.',
  },
  {
    when: 'in its details, open beside the selection',
    before: (page: Page) => row(page, '-€12.40').open.click(),
    countAgain: async (page: Page) => {
      await setInTotals(page, 'Leave out of totals');
      await setInTotals(page, 'Count in totals');
    },
    retry: 'Check it before you try again.',
  },
])
  test(`after an unconfirmed leaving out of two rows and counting one again ${when}, leaving both out changes that one`, async ({
    page,
    bankData,
  }) => {
    await bakery(page, bankData, {});
    await page.goto('/transactions');
    await before(page);
    await selectBakeryRows(page);
    await loseReplies(page, LEAVE_OUT_URL, {times: 2});
    await leaveOut(page);
    await expect(toasts(page)).toHaveText(`${BULK_UNCONFIRMED}. ${retry}`);
    expect(await countAfterToasts(page, toasts(page))).toBe(1);

    await countAgain(page);
    await expect(transactionDetails(page).inTotals).toContainText('Spending');
    await leaveOut(page);
    await expect(page.getByText('1 left out of totals', {exact: true})).toBeVisible();
    for (const amount of ['-€12.40', '-€8.10'])
      await expect(row(page, amount).leftOut).toHaveText('Left out');
  });

test('in Categorize, picking the category of an unconfirmed save again sends the same save, unless another was picked in between', async ({
  page,
  bankData,
}) => {
  const [, , , alone] = await bakery(page, bankData, {});
  const url = correctionUrl(alone);
  const lost = await loseReplies(page, url, {times: 4});
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions?uncategorized=true&oneByOne=true');
  const walk = categorizeWalk(page);
  const pick = async (name: string) => {
    await walk.categories.getByRole('button', {name}).click();
    await expect(walk.categories.getByRole('button', {name})).toBeEnabled();
  };
  await pick('Groceries');
  await expect(toasts(page)).toHaveText(
    "Couldn't confirm whether the change was saved. Try again.",
  );
  expect(await countAfterToasts(page, toasts(page))).toBe(1);
  await expect(walk.progress).toHaveText(/^\d of 4$/);
  const [groceries] = lost.map((request) => request.postDataJSON() as unknown);
  await errorReply(page, impactUrl(alone), {...REFUSED, times: 1});
  await pick('Eating out');
  await pick('Groceries');
  await expect.poll(() => lost.length).toBe(4);
  expect(lost[2].postDataJSON()).not.toEqual(groceries);

  await errorReply(page, impactUrl(alone), REFUSED);
  const again = page.waitForRequest(url);
  await walk.categories.getByRole('button', {name: 'Groceries'}).click();
  expect((await again).postDataJSON()).toEqual(lost[2].postDataJSON());
  await expect(walk.progress).toHaveText(/^2 of 4$/);
});

test('a new tag goes to the rows picked when it was made, and a lost answer is not offered as a retry for other rows', async ({
  page,
  bankData,
}) => {
  const ids = await bakery(page, bankData, {});
  await page.goto('/transactions');
  await selectBakeryRows(page);
  const release = await holdRequests(page, '**/tags', {method: 'POST'});
  const lost = await loseReplies(page, '**/bank-transactions/bulk-tag', {times: 2});
  try {
    await selectionDock(page).tag.click();
    await page.getByPlaceholder('Search or create a tag…').fill('Example trip');
    await page.getByRole('option', {name: 'Create "Example trip"'}).click();
    await expect.poll(() => release.held.length).toBe(1);
    await row(page, '-€48.00').select.click();
  } finally {
    release();
  }
  await expect(toasts(page)).toHaveText(`${BULK_UNCONFIRMED}. Check it before you try again.`);
  expect(lost[0].postDataJSON()).toMatchObject({
    transactionIds: expect.arrayContaining(ids.slice(0, 2)),
  });
  await expect(selectionDock(page).summary).toHaveText(/^3 selected/);
  await selectionDock(page).tag.click();
  await page.getByRole('option', {name: 'Example trip'}).click();
  await expect(page.getByText('Tagged 1 with Example trip')).toBeVisible();
});

test('in Categorize, a save made as the connection dropped keeps its row when it returns, and the next try finds it', async ({
  page,
  bankData,
}) => {
  const [, , , alone] = await bakery(page, bankData, {});
  const url = correctionUrl(alone);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions?uncategorized=true&oneByOne=true');
  const walk = categorizeWalk(page);
  const groceries = walk.categories.getByRole('button', {name: 'Groceries'});
  const {lost, reconnect} = await dropConnectionAfter(page, url);
  await groceries.click();
  await expect(page.getByText(BULK_UNCONFIRMED)).toBeVisible();
  await setToastsPaused(page, true);
  const listRead = page.waitForResponse(/\/bank-transactions\?/);
  await reconnect();
  await listRead;
  await expect(walk.progress).toHaveText(/^1 of 4$/);
  const again = page.waitForRequest(url);
  await groceries.click();
  expect((await again).postDataJSON()).toEqual(lost[0].postDataJSON());
  await expect(walk.progress).toHaveText(/^2 of 4$/);
  await expect(page.getByText(BULK_UNCONFIRMED)).toHaveCount(0);
});

test('leaving out every matching row again after a sync added one leaves the new one out too', async ({
  page,
  bankData,
}) => {
  await page.clock.setFixedTime(NOW);
  const rows = (length: number) => ({
    accounts: [{transactions: Array.from({length}, () => payment('2026-12-02', '-1.00'))}],
  });
  await bankData(rows(51));
  await page.goto('/transactions?search=bakery');
  const dock = selectionDock(page);
  const summary = page.getByRole('status').filter({hasText: /selected/});
  await row(page, '-€1.00').select.first().click();
  await dock.root.getByRole('button', {name: 'Select 50 shown'}).click();
  await dock.root.getByRole('button', {name: 'Select all 51'}).click();
  await loseReplies(page, LEAVE_OUT_URL, {times: 2});
  await leaveOut(page);
  await expect(page.getByText(BULK_UNCONFIRMED)).toBeVisible();

  await bankData(rows(1));
  await readListAgain(page);
  await expect(summary).toContainText('52');
  await leaveOut(page);
  await expect(page.getByText('1 left out of totals', {exact: true})).toBeVisible();
});

for (const {when, address, change, saved} of [
  {
    when: 'leave-out',
    address: '/transactions',
    change: 'leaving out of totals',
    saved: '2 left out of totals',
  },
  {
    when: 'leave-out under the Spending filter',
    address: '/transactions?cashFlows=%5B%22SPENDING%22%5D',
    change: 'leaving out of totals',
    saved: '2 left out of totals',
  },
  {when: 'tag', address: '/transactions', change: 'tag', saved: 'Tagged 2 with Example trip'},
  {
    when: 'category under Uncategorized',
    address: '/transactions?uncategorized=true',
    change: 'category',
    saved: 'Changed 2 to Groceries',
  },
])
  test(`a bulk ${when} saved as the connection dropped is found by itself when it returns, and says how many it changed`, async ({
    page,
    bankData,
  }) => {
    const {url, apply, send} = BULK_CHANGES.find((bulk) => bulk.change === change)!;
    await bakery(page, bankData, {});
    const created = await page.request.post(`${API_URL}/tags`, {
      headers: APP_ORIGIN_HEADERS,
      data: {name: 'Example trip'},
    });
    expect(created.ok()).toBe(true);
    await page.goto(address);
    await selectBakeryRows(page);
    await apply(page);
    const {lost, reconnect} = await dropConnectionAfter(page, url);
    await send(page);
    await expect(page.getByText(BULK_UNCONFIRMED)).toBeVisible();
    await setToastsPaused(page, true);
    const release = await holdRequests(page, url);
    const listRead = page.waitForResponse(/\/bank-transactions\?/);
    try {
      await reconnect();
      await listRead;
      await expect.poll(() => release.held.length).toBe(1);
      expect(release.held[0].postDataJSON()).toEqual(lost[0].postDataJSON());
      await nextFrames(page);
    } finally {
      release();
    }
    await expect(page.getByText(saved)).toBeVisible();
    await expect(page.getByText(BULK_UNCONFIRMED)).toHaveCount(0);
    expect(await countAfterToasts(page, toasts(page))).toBe(1);
    await expect(selectionDock(page).root).toBeHidden();
  });

test('a refused bulk category says that nothing changed', async ({page, bankData}) => {
  await bakery(page, bankData, {});
  await page.goto('/transactions');
  await row(page, '-€48.00').select.click();
  await selectionDock(page).category.click();
  await page.getByRole('option', {name: 'Groceries'}).click();
  await errorReply(page, '**/bank-transactions/bulk-category', REFUSED);
  await page.getByRole('button', {name: 'Change 1'}).click();
  await expect(page.getByRole('alert')).toContainText('Nothing changed. Try again.');
  expect(await countAfterToasts(page, page.getByText(/Couldn't/))).toBe(1);
});
