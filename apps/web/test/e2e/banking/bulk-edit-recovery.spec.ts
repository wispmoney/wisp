import type {Locator, Page} from '@playwright/test';
import type {BankTransactionBulkLeftOutOfTotalsUpdate} from '@wisp/contracts';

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
import {
  errorReply,
  fulfillError,
  holdRequests,
  loseConnection,
  loseReplies,
} from '../../utils/api-mocks';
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
  staying: 2,
};
const TAG = {
  change: 'tag',
  address: '/transactions',
  url: '**/bank-transactions/bulk-tag',
  choose: (bulk: Bulk) => bulk.chooseTag('Example trip'),
  saved: '2 transactions tagged with Example trip',
  staying: 4,
};
const TOTALS = {
  change: 'leaving out of totals under the Spending filter',
  address: '/transactions?cashFlows=%5B%22SPENDING%22%5D',
  url: '**/bank-transactions/bulk-left-out-of-totals',
  choose: (bulk: Bulk) => bulk.totals.click(),
  saved: '2 transactions left out of totals',
  staying: 2,
};
const CHANGES = [CATEGORY, TAG, TOTALS];

async function chooseForTwo(page: Page, bankData: BankData, {address, choose}: typeof CATEGORY) {
  const ids = await bakery(page, bankData, {});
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
  return {...bulk, ids};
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
        await expect(transactionList(page).rows).toHaveCount(change.staying);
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
      then: (route) => fulfillError(route, 422),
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

  test('an Undo whose answer is lost can be tried again from its toast', async ({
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
  });

  test('an Undo that a change on another device replaced says so, and leaves the menu', async ({
    page,
    bankData,
  }) => {
    const bulk = await chooseForTwo(page, bankData, TAG);
    const toast = notice(page);
    await bulk.save.click();
    await expect(toast.undo).toBeVisible();
    const elsewhere = await page.request.patch(
      `${API_URL}/bank-transactions/bulk-left-out-of-totals`,
      {
        headers: APP_ORIGIN_HEADERS,
        data: {
          transactionIds: [bulk.ids[2]],
          leftOutOfTotals: true,
        } satisfies BankTransactionBulkLeftOutOfTotalsUpdate,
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

  test('leaving Transactions with an unconfirmed bulk edit says once to check it', async ({
    page,
    bankData,
  }) => {
    const bulk = await chooseForTwo(page, bankData, TOTALS);
    await loseReplies(page, TOTALS.url, {times: 2});
    await bulk.save.click();
    await expect(bulk.save).toHaveAccessibleName(CHECK_AGAIN);
    await bulk.closeSheet();
    await page.getByRole('link', {name: 'Home', exact: true}).click();
    await expect(transactionList(page).title).toHaveCount(0);
    await expect(messages(page)).toHaveText(
      "Couldn't confirm whether the change was saved. Check it before you try again.",
    );
  });

  test('similar transactions that can’t be found say so once in their place, and Try again finds them', async ({
    page,
    bankData,
  }) => {
    await bakery(page, bankData, {});
    await page.goto('/transactions');
    const bulk = bulkEditing(page);
    await bulk.start.click();
    await row(page, '-€12.40').open.click();
    await errorReply(page, '**/bulk-category/preview', {times: 1});
    await bulk.chooseCategory('Groceries');
    const failure = page.getByText(/^Couldn't find similar transactions\./);
    await expect(failure).toHaveText("Couldn't find similar transactions.Try again");
    await expect(messages(page)).toHaveCount(1);
    await expect(bulk.save).toBeEnabled();
    const before = await boxOf(bulk.sheet);
    await bulk.sheet.getByRole('button', {name: 'Try again'}).click();
    await expect(bulk.similar).toBeEnabled();
    await expect(failure).toHaveCount(0);
    expect(layoutShifts(before, await boxOf(bulk.sheet))).toEqual([]);
  });

  test('tags that can’t load say so once, and Try again loads them', async ({page, bankData}) => {
    await bakery(page, bankData, {tags: [{name: 'Example trip', color: 'blue'}]});
    let failing = true;
    await errorReply(page, '**/tags', {method: 'GET', status: 422, when: () => failing});
    await page.goto('/transactions');
    const bulk = bulkEditing(page);
    await bulk.start.click();
    await row(page, '-€12.40').open.click();
    await bulk.tag.click();
    const failure = page.getByText(/^Couldn't load your tags\./);
    await expect(failure).toHaveText("Couldn't load your tags.Try again", {timeout: 9000});
    await expect(messages(page)).toHaveCount(1);
    failing = false;
    await bulk.sheet.getByRole('button', {name: 'Try again'}).click();
    await expect(bulk.option('Example trip')).toBeVisible();
  });

  test('a new tag that can’t be made says so once on its button, or in a toast once the sheet is closed', async ({
    page,
    bankData,
  }) => {
    await bakery(page, bankData, {});
    await page.goto('/transactions');
    const bulk = bulkEditing(page);
    await bulk.start.click();
    await row(page, '-€12.40').open.click();
    await bulk.tag.click();
    await errorReply(page, '**/tags', {method: 'POST', times: 1});
    await page.getByRole('combobox', {name: 'Find or add a tag'}).fill('Example trip');
    await bulk.sheet.getByRole('button', {name: 'Add "Example trip"'}).click();
    const again = bulk.sheet.getByRole('button', {name: "Couldn't add · Try again"});
    await expect(again).toBeVisible();
    await expect(messages(page)).toHaveText("Couldn't create the tag. Try again.");

    const later = await holdRequests(page, '**/tags', {
      method: 'POST',
      then: (route) => fulfillError(route, 500),
    });
    try {
      await again.click();
      await expect.poll(() => later.held.length).toBe(1);
      await bulk.closeSheet();
    } finally {
      later();
    }
    await expect(messages(page)).toHaveText("Couldn't create the tag. Try again.");
  });
});

test.describe('keyboard focus when the sheet closes during a save', () => {
  test.use(DESKTOP);

  test('goes to the bar’s state while saving, stays there when it can’t be confirmed, also offline, and to the action after a refusal', async ({
    page,
    bankData,
  }) => {
    const bulk = await chooseForTwo(page, bankData, TOTALS);
    const saving = await holdRequests(page, TOTALS.url, {
      times: 2,
      then: (route) => route.abort('internetdisconnected'),
    });
    let reachable = true;
    await loseConnection(page, '**/health', {when: () => !reachable});
    try {
      await bulk.save.focus();
      await page.keyboard.press('Enter');
      await expect(bulk.save).toHaveAccessibleName('Saving…');
      await page.keyboard.press('Escape');
      await expect(bulk.sheet).toHaveCount(0);
      await expect(bulk.state).toHaveAccessibleName('Saving…');
      await expect(bulk.state).toBeFocused();
      reachable = false;
    } finally {
      saving();
    }
    await expect(bulk.state).toHaveAccessibleName('Offline · Connect to check');
    await expect(bulk.state).toBeFocused();
    await errorReply(page, TOTALS.url, REFUSED);
    reachable = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(messages(page)).toHaveText("Couldn't save the change. Nothing was changed.");
    await expect(bulk.totals).toBeFocused();
  });

  test('goes to Check again when the unconfirmed sheet closes', async ({page, bankData}) => {
    const bulk = await chooseForTwo(page, bankData, TOTALS);
    await loseReplies(page, TOTALS.url, {times: 2});
    await bulk.save.click();
    await expect(bulk.save).toHaveAccessibleName(CHECK_AGAIN);
    await page.keyboard.press('Escape');
    await expect(bulk.sheet).toHaveCount(0);
    await expect(bulk.checkAgain).toBeFocused();
  });
});
