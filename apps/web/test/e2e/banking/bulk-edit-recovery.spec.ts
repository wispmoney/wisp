import type {Locator, Page} from '@playwright/test';
import type {BankTransactionLeftOutOfTotalsUpdate} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  bulkEditing,
  expect,
  notice,
  test,
  transactionList,
  transactionsMenu,
} from '../../fixtures';
import {errorReply, holdRequests, loseConnection, loseReplies} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {boxOf, layoutShifts} from '../../utils/layout';
import {offlineStatus} from '../../utils/saved-data';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {
  type BankData,
  REFUSED,
  UNDO_URL,
  bakery,
  dropConnectionAfter,
  row,
} from '../../utils/transaction-correction';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

const PHONE = {viewport: {width: 390, height: 844}, hasTouch: true};
const DESKTOP = {viewport: {width: 1280, height: 900}, hasTouch: false};

const CHECK_AGAIN = "Couldn't confirm · Check again";
const UNCONFIRMED = "Can't reach Wisp to check whether the change was saved.";

type Bulk = ReturnType<typeof bulkEditing>;

const CATEGORY = {
  change: 'category under Uncategorized',
  address: '/transactions?uncategorized=true',
  url: '**/bank-transactions/bulk-category',
  choose: (bulk: Bulk) => bulk.chooseCategory('Groceries'),
  saved: '2 transactions changed to Groceries',
};
const TAG = {
  change: 'tag',
  address: '/transactions',
  url: '**/bank-transactions/bulk-tag',
  choose: (bulk: Bulk) => bulk.chooseTag('Example trip'),
  saved: '2 transactions tagged with Example trip',
};
const TOTALS = {
  change: 'leaving out of totals under the Spending filter',
  address: '/transactions?cashFlows=%5B%22SPENDING%22%5D',
  url: '**/bank-transactions/bulk-left-out-of-totals',
  choose: (bulk: Bulk) => bulk.totals.click(),
  saved: '2 transactions left out of totals',
};
const CHANGES = [CATEGORY, TAG, TOTALS];

async function chooseForTwo(page: Page, bankData: BankData, {address, choose}: typeof CATEGORY) {
  await bakery(page, bankData, {});
  const created = await page.request.post(`${API_URL}/tags`, {
    headers: APP_ORIGIN_HEADERS,
    data: {name: 'Example trip'},
  });
  expect(created.ok()).toBe(true);
  await page.goto(address);
  const bulk = bulkEditing(page);
  await bulk.start.click();
  for (const amount of ['-€12.40', '-€8.10']) await row(page, amount).open.click();
  await choose(bulk);
  await expect(bulk.save).toBeEnabled();
  return bulk;
}

async function readListAgain(page: Page) {
  const read = page.waitForResponse(/\/bank-transactions\?/);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', {bubbles: true})));
  await read;
  await nextFrames(page);
}

const messages = (page: Page): Locator =>
  page.getByRole('alert').or(toasts(page)).or(notice(page).root);

for (const {device, use} of [
  {device: 'a phone', use: PHONE},
  {device: 'a computer', use: DESKTOP},
])
  test.describe(`on ${device}`, () => {
    test.use(use);

    for (const change of CHANGES)
      test(`a bulk ${change.change} whose answers are lost while Wisp still answers keeps the bar as sent, also once the list is read again, and Check again finds it`, async ({
        page,
        bankData,
      }) => {
        const bulk = await chooseForTwo(page, bankData, change);
        const lost = await loseReplies(page, change.url, {times: 2});
        await bulk.save.click();
        await expect(bulk.save).toHaveAccessibleName(CHECK_AGAIN);
        await expect(messages(page)).toHaveText(UNCONFIRMED);
        await bulk.sheet.getByRole('button', {name: 'Close'}).click();
        await expect(bulk.sheet).toHaveCount(0);

        const before = await boxOf(bulk.bar);
        await readListAgain(page);
        if (change !== TAG) await expect(transactionList(page).rows).toHaveCount(2);
        await expect(bulk.count).toHaveText('2 selected');
        await expect(bulk.all).toHaveCount(0);
        await expect(bulk.category).toHaveCount(0);
        await expect(messages(page)).toHaveText(UNCONFIRMED);

        const release = await holdRequests(page, change.url);
        try {
          await bulk.checkAgain.click();
          await expect(bulk.bar.getByRole('button', {name: 'Checking…'})).toBeVisible();
          await expect(bulk.count).toHaveText('2 selected');
          expect(layoutShifts(before, await boxOf(bulk.bar))).toEqual([]);
          await expect.poll(() => release.held.length).toBe(1);
          expect(release.held[0].postDataJSON()).toEqual(lost[0].postDataJSON());
        } finally {
          release();
        }
        await expect(notice(page).root).toContainText(change.saved);
        await expect(messages(page)).toHaveCount(1);
        await expect(bulk.bar).toHaveCount(0);
        await notice(page).undo.click();
        await expect(notice(page).root).toHaveText('Change undone');
      });
  });

test.describe('when the connection drops', () => {
  test.use(DESKTOP);

  for (const change of CHANGES)
    test(`a bulk ${change.change} is found by itself when it returns, and says how many it changed`, async ({
      page,
      bankData,
    }) => {
      const bulk = await chooseForTwo(page, bankData, change);
      const {lost, reconnect} = await dropConnectionAfter(page, change.url);
      await bulk.save.click();
      await expect(bulk.save).toHaveAccessibleName('Offline · Connect to check');
      await expect(messages(page)).toHaveText(UNCONFIRMED);
      const release = await holdRequests(page, change.url);
      try {
        await reconnect();
        await expect.poll(() => release.held.length).toBe(1);
        expect(release.held[0].postDataJSON()).toEqual(lost[0].postDataJSON());
        await expect(bulk.save).toHaveAccessibleName('Checking…');
      } finally {
        release();
      }
      await expect(notice(page).root).toContainText(change.saved);
      await expect(messages(page)).toHaveCount(1);
      await expect(bulk.bar).toHaveCount(0);
      expect(release.held).toHaveLength(1);
    });

  test('a resend by itself that fails too leaves one message and the way to try again', async ({
    page,
    bankData,
  }) => {
    const bulk = await chooseForTwo(page, bankData, TOTALS);
    const {reconnect} = await dropConnectionAfter(page, TOTALS.url);
    await bulk.save.click();
    await expect(messages(page)).toHaveText(UNCONFIRMED);
    await page.keyboard.press('Escape');
    await expect(bulk.sheet).toHaveCount(0);
    const lostAgain = await loseReplies(page, TOTALS.url, {times: 2});
    await reconnect();
    await expect.poll(() => lostAgain.length).toBe(2);
    await expect(bulk.checkAgain).toBeEnabled();
    await expect(messages(page)).toHaveText(UNCONFIRMED);
    expect(await countAfterToasts(page, messages(page))).toBe(1);
    await bulk.checkAgain.click();
    await expect(notice(page).root).toContainText(TOTALS.saved);
    await expect(messages(page)).toHaveCount(1);
  });

  test('while the person is already checking again, the change is sent and reported once', async ({
    page,
    bankData,
  }) => {
    const bulk = await chooseForTwo(page, bankData, TOTALS);
    await loseReplies(page, TOTALS.url, {times: 2});
    await bulk.save.click();
    await expect(bulk.save).toHaveAccessibleName(CHECK_AGAIN);
    const {reconnect} = await dropConnectionAfter(page, TOTALS.url);
    await bulk.save.click();
    await expect(bulk.save).toHaveAccessibleName('Offline · Connect to check');
    expect(await countAfterToasts(page, messages(page))).toBe(1);
    const sent: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/bulk-left-out-of-totals')) sent.push(request.url());
    });
    await reconnect();
    await expect(notice(page).root).toContainText(TOTALS.saved);
    await expect(messages(page)).toHaveCount(1);
    expect(sent).toHaveLength(1);
  });

  test('coming back while a check is under way sends nothing more', async ({page, bankData}) => {
    const bulk = await chooseForTwo(page, bankData, TOTALS);
    await loseReplies(page, TOTALS.url, {times: 2});
    await bulk.save.click();
    await expect(bulk.save).toHaveAccessibleName(CHECK_AGAIN);
    const release = await holdRequests(page, TOTALS.url);
    let unreachable = true;
    await loseConnection(page, '**/health', {when: () => unreachable});
    await loseConnection(page, /\/bank-transactions\?/, {when: () => unreachable});
    try {
      await bulk.save.click();
      await expect.poll(() => release.held.length).toBe(1);
      await page.evaluate(() =>
        document.dispatchEvent(new Event('visibilitychange', {bubbles: true})),
      );
      await expect(offlineStatus(page)).toBeVisible();
      unreachable = false;
      await page.evaluate(() => window.dispatchEvent(new Event('focus')));
      await expect(offlineStatus(page)).toHaveCount(0);
      await nextFrames(page);
      expect(release.held).toHaveLength(1);
    } finally {
      release();
    }
    await expect(notice(page).root).toContainText(TOTALS.saved);
    await expect(messages(page)).toHaveCount(1);
    expect(release.held).toHaveLength(1);
  });
});

test.describe('failures', () => {
  test.use(DESKTOP);

  test('a refused bulk edit says so once on its button, which stays in place, and Try again saves it', async ({
    page,
    bankData,
  }) => {
    const bulk = await chooseForTwo(page, bankData, CATEGORY);
    await errorReply(page, CATEGORY.url, {...REFUSED, times: 1});
    const before = await boxOf(bulk.save);
    await bulk.save.click();
    await expect(bulk.save).toHaveAccessibleName("Couldn't save · Try again");
    await expect(messages(page)).toHaveText("Couldn't save the change. Nothing was changed.");
    expect(layoutShifts(before, await boxOf(bulk.save))).toEqual([]);
    await bulk.save.click();
    await expect(notice(page).root).toContainText(CATEGORY.saved);
  });

  test('a bulk edit refused after its sheet was closed is reported once, and the rows stay selected', async ({
    page,
    bankData,
  }) => {
    const bulk = await chooseForTwo(page, bankData, TOTALS);
    const release = await holdRequests(page, TOTALS.url, {
      then: (route) => route.fulfill({status: 422, json: REFUSED.body}),
    });
    try {
      await bulk.save.click();
      await page.keyboard.press('Escape');
      await expect(bulk.sheet).toHaveCount(0);
      await expect(bulk.bar.getByRole('button', {name: 'Saving…'})).toBeVisible();
      await expect(bulk.cancel).toBeDisabled();
    } finally {
      release();
    }
    await expect(messages(page)).toHaveText("Couldn't save the change. Nothing was changed.");
    await expect(bulk.count).toHaveText('2 selected');
    await expect(bulk.totals).toBeEnabled();
  });

  test('a bulk edit whose answers are lost after its page was left says to check it', async ({
    page,
    bankData,
  }) => {
    const bulk = await chooseForTwo(page, bankData, TOTALS);
    const release = await holdRequests(page, TOTALS.url, {then: (route) => route.abort()});
    try {
      await bulk.save.click();
      await page.keyboard.press('Escape');
      await expect(bulk.sheet).toHaveCount(0);
      await page.getByRole('link', {name: 'Home', exact: true}).click();
      await expect(transactionList(page).title).toHaveCount(0);
    } finally {
      release();
    }
    await expect(messages(page)).toHaveText(
      "Couldn't confirm whether the change was saved. Check it before you try again.",
    );
  });

  test('an Undo whose answer is lost can be tried again from its toast, and one replaced elsewhere says it is gone', async ({
    page,
    bankData,
  }) => {
    const bulk = await chooseForTwo(page, bankData, TAG);
    const toast = notice(page);
    await bulk.save.click();
    await loseReplies(page, UNDO_URL, {times: 1});
    await toast.undo.click();
    await expect(toast.root).toContainText("Couldn't confirm the undo.");
    await expect(messages(page)).toHaveCount(1);
    await toast.tryAgain.click();
    await expect(toast.root).toHaveText('Change undone');

    await bulk.start.click();
    await row(page, '-€12.40').open.click();
    await bulk.chooseTag('Example trip');
    await bulk.save.click();
    await expect(toast.undo).toBeVisible();
    const id = (await row(page, '-€6.30').root.getAttribute('data-testid'))!.slice(-36);
    const elsewhere = await page.request.patch(
      `${API_URL}/bank-transactions/bulk-left-out-of-totals`,
      {
        headers: APP_ORIGIN_HEADERS,
        data: {
          transactionIds: [id],
          leftOutOfTotals: true,
        } satisfies BankTransactionLeftOutOfTotalsUpdate & {transactionIds: string[]},
      },
    );
    expect(elsewhere.ok()).toBe(true);
    await toast.undo.click();
    await expect(toast.root).toHaveText("This change can't be undone any more.");
    const menu = transactionsMenu(page);
    await menu.open();
    await expect(menu.select).toBeVisible();
    await expect(menu.undo).toHaveCount(0);
  });
});
