import type {Page, Request} from '@playwright/test';
import type {BankTransactionCategoryUpdate} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  categorizeWalk,
  expect,
  test,
  transactionDetails,
} from '../../fixtures';
import {errorReply, holdRequests, loseConnection, loseReplies} from '../../utils/api-mocks';
import {skipClock} from '../../utils/clock';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import {countAfterToasts, setToastsPaused, toasts} from '../../utils/toasts';
import {
  FOLLOWED,
  MANUAL,
  REFUSED,
  UNCATEGORIZED,
  UNDO_URL,
  bakery,
  correctionUrl,
  dropConnectionAfter,
  impactUrl,
  openFirst,
  places,
  reviewWithSecondTicked,
  row,
  stored,
} from '../../utils/transaction-correction';
import {chooseCategory} from '../../utils/transaction-details';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block', viewport: {width: 1280, height: 900}});

const MINUTE = 60_000;
const NO_LONGER_UNDOABLE = "This change can't be undone any more.";
const UNCONFIRMED = "Can't reach Wisp to check whether the change was saved.";
const UNCONFIRMED_IN_CATEGORIZE = "Couldn't confirm whether the change was saved";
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
  expect(await countAfterToasts(page, alert)).toBe(1);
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
  expect(await countAfterToasts(page, alert)).toBe(1);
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
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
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
  await expect(page.getByText(UNCONFIRMED_IN_CATEGORIZE)).toBeVisible();
  await setToastsPaused(page, true);
  const listRead = page.waitForResponse(/\/bank-transactions\?/);
  await reconnect();
  await listRead;
  await expect(walk.progress).toHaveText(/^1 of 4$/);
  const again = page.waitForRequest(url);
  await groceries.click();
  expect((await again).postDataJSON()).toEqual(lost[0].postDataJSON());
  await expect(walk.progress).toHaveText(/^2 of 4$/);
  await expect(page.getByText(UNCONFIRMED_IN_CATEGORIZE)).toHaveCount(0);
});
