import type {Locator, Page} from '@playwright/test';
import type {BankTransactionBulkLeftOutOfTotalsUpdate} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  bulkEditing,
  expect,
  messages,
  notice,
  test,
  transactionDetails,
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
import {
  allOf,
  animationsSettled,
  atDoubleText,
  atLargeText,
  boxOf,
  isLineAbove,
  layoutShifts,
  textFits,
} from '../../utils/layout';
import {offlineStatus} from '../../utils/saved-data';
import {countAfterToasts} from '../../utils/toasts';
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

const CHECK_AGAIN = 'Check again';
const UNCONFIRMED = "Couldn't confirm the change was saved.";

type Bulk = ReturnType<typeof bulkEditing>;

const CATEGORY = {
  change: 'category under Uncategorized',
  address: '/transactions?uncategorized=true',
  url: '**/bank-transactions/bulk-category',
  choose: (bulk: Bulk) => bulk.chooseCategory('Groceries'),
  saved: '2 transactions changed to Groceries',
  unconfirmed: ['Check again', 'Tag', 'Leave out'],
  staying: 2,
};
const TAG = {
  change: 'tag',
  address: '/transactions',
  url: '**/bank-transactions/bulk-tag',
  choose: (bulk: Bulk) => bulk.chooseTag('Example trip'),
  saved: '2 transactions tagged with Example trip',
  unconfirmed: ['Category', 'Check again', 'Leave out'],
  staying: 4,
};
const TOTALS = {
  change: 'leaving out of totals under the Spending filter',
  address: '/transactions?cashFlows=%5B%22SPENDING%22%5D',
  url: '**/bank-transactions/bulk-left-out-of-totals',
  choose: (bulk: Bulk) => bulk.totals.click(),
  saved: '2 transactions left out of totals',
  unconfirmed: ['Category', 'Tag', 'Check again'],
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
  await bulk.start();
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

async function retryInPlace(page: Page, layer: Locator, url: string) {
  const again = layer.getByRole('button', {name: /^Try(ing)? again/});
  await animationsSettled(layer);
  const before = await boxOf(again);
  const release = await holdRequests(page, url);
  try {
    await again.focus();
    await page.keyboard.press('Enter');
    await expect.poll(() => release.held.length).toBe(1);
    await expect(again).toHaveAttribute('aria-busy', 'true');
    await expect(again).toHaveAccessibleName('Trying again…');
    await expect(again).toBeFocused();
    expect(layoutShifts([before], [await boxOf(again)])).toEqual([]);
  } finally {
    release();
  }
}

async function addTrip(page: Page) {
  const bulk = bulkEditing(page);
  await bulk.start();
  await row(page, '-€12.40').open.click();
  await bulk.tag.click();
  await page.getByRole('combobox', {name: 'Find or add a tag'}).fill('Example trip');
  await bulk.sheet.getByRole('button', {name: 'Add "Example trip"'}).click();
}

for (const {device, use} of [
  {device: 'a narrow phone', use: {...PHONE, viewport: {width: 320, height: 700}}},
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
        expect(await countAfterToasts(page, messages(page))).toBe(1);
        await bulk.sheet.getByRole('button', {name: 'Close'}).click();
        await expect(bulk.sheet).toHaveCount(0);

        const places = async () =>
          Promise.all([bulk.bar, ...(await allOf(bulk.actions))].map(boxOf));
        const before = await places();
        await readListAgain(page);
        await expect(transactionList(page).rows).toHaveCount(change.staying);
        await expect(bulk.count).toHaveText('2 not confirmed');
        await expect(bulk.all).toBeDisabled();
        for (const [index, name] of change.unconfirmed.entries()) {
          const action = bulk.actions.nth(index);
          await expect(action).toHaveAccessibleName(name);
          await expect(action).toBeEnabled({enabled: name === 'Check again'});
        }
        await expect(messages(page)).toHaveText(UNCONFIRMED);
        expect(await countAfterToasts(page, messages(page))).toBe(1);

        const release = await holdRequests(page, change.url);
        try {
          await bulk.checkAgain.click();
          const checking = bulk.bar.getByRole('button', {name: 'Checking…'});
          expect(await textFits(checking)).toBe(true);
          await expect(bulk.count).toHaveText('2 not confirmed');
          expect(layoutShifts(before, await places())).toEqual([]);
          await expect.poll(() => release.held.length).toBe(1);
          expect(release.held[0].postDataJSON()).toEqual(lost[0].postDataJSON());
        } finally {
          release();
        }
        await expect(notice(page).root).toContainText(change.saved);
        expect(await countAfterToasts(page, messages(page))).toBe(1);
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
      expect(await countAfterToasts(page, messages(page))).toBe(1);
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
      expect(await countAfterToasts(page, messages(page))).toBe(1);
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
    expect(await countAfterToasts(page, messages(page))).toBe(1);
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
    expect(await countAfterToasts(page, messages(page))).toBe(1);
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
    expect(await countAfterToasts(page, messages(page))).toBe(1);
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
    expect(await countAfterToasts(page, messages(page))).toBe(1);
    expect(release.held).toHaveLength(1);
  });
});

test.describe('failures', () => {
  test.use(DESKTOP);

  test('a refused bulk edit says so once above its button, which stays in place, and Try again saves it', async ({
    page,
    bankData,
  }) => {
    const bulk = await chooseForTwo(page, bankData, CATEGORY);
    await errorReply(page, CATEGORY.url, {...REFUSED, times: 1});
    await animationsSettled(bulk.sheet);
    const before = await boxOf(bulk.save);
    await bulk.save.click();
    await expect(bulk.save).toHaveAccessibleName('Try again');
    await expect(messages(page)).toHaveText("Couldn't save the change. Nothing was changed.");
    expect(await countAfterToasts(page, messages(page))).toBe(1);
    expect(layoutShifts(before, await boxOf(bulk.save))).toEqual([]);
    expect(await isLineAbove(messages(page), bulk.save)).toBe(true);
    await bulk.save.click();
    await expect(notice(page).root).toContainText(CATEGORY.saved);
  });

  for (const {at, text} of [
    {at: '150%', text: atLargeText},
    {at: '200%', text: atDoubleText},
  ])
    test(`at ${at} text on a 320 px phone, the button of a bulk edit keeps its place when the edit is refused and when the device is offline`, async ({
      page,
      bankData,
    }) => {
      const bulk = await chooseForTwo(page, bankData, CATEGORY);
      await errorReply(page, CATEGORY.url, {...REFUSED, times: 1});
      await page.setViewportSize({width: 320, height: 700});
      await text(page, async () => {
        await animationsSettled(bulk.sheet);
        const before = await boxOf(bulk.save);
        await page.context().setOffline(true);
        await expect(bulk.save).toHaveAccessibleName('Offline · Connect to save');
        expect(layoutShifts(before, await boxOf(bulk.save))).toEqual([]);
        await page.context().setOffline(false);
        await expect(bulk.save).toHaveAccessibleName('Update 2 transactions');
        await bulk.save.click();
        await expect(bulk.save).toHaveAccessibleName('Try again');
        expect(layoutShifts(before, await boxOf(bulk.save))).toEqual([]);
      });
    });

  test('a bulk edit refused after its sheet was closed is reported once, and the rows stay selected', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 320, height: 700});
    const bulk = await chooseForTwo(page, bankData, TAG);
    const actionPlaces = async () => Promise.all((await allOf(bulk.actions)).map(boxOf));
    await bulk.closeSheet();
    const places = await actionPlaces();
    const all = await boxOf(bulk.all);
    await TAG.choose(bulk);
    const release = await holdRequests(page, TAG.url, {
      then: (route) => fulfillError(route, 422),
    });
    try {
      await bulk.save.click();
      await page.keyboard.press('Escape');
      await expect(bulk.sheet).toHaveCount(0);
      await expect(bulk.state).toHaveAccessibleName('Saving…');
      expect(layoutShifts(places, await actionPlaces())).toEqual([]);
      await expect(bulk.all).toBeDisabled();
      expect(layoutShifts(all, await boxOf(bulk.all))).toEqual([]);
      await expect(bulk.category).toBeDisabled();
      await expect(bulk.totals).toBeDisabled();
      await expect(bulk.cancel).toBeDisabled();
      await page.goBack();
      await nextFrames(page);
      await expect(bulk.state).toHaveAccessibleName('Saving…');
    } finally {
      release();
    }
    await expect(messages(page)).toHaveText("Couldn't save the change. Nothing was changed.");
    expect(await countAfterToasts(page, messages(page))).toBe(1);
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
      "Couldn't confirm the change was saved. Check it before you try again.",
    );
    expect(await countAfterToasts(page, messages(page))).toBe(1);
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
    expect(await countAfterToasts(page, messages(page))).toBe(1);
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
    expect(await countAfterToasts(page, messages(page))).toBe(1);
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
      "Couldn't confirm the change was saved. Check it before you try again.",
    );
    expect(await countAfterToasts(page, messages(page))).toBe(1);
  });

  test('similar transactions that can’t be found say so once in their place, and Try again waits there and finds them', async ({
    page,
    bankData,
  }) => {
    await bakery(page, bankData, {});
    await page.goto('/transactions');
    const bulk = bulkEditing(page);
    await bulk.start();
    await row(page, '-€12.40').open.click();
    await errorReply(page, '**/bulk-category/preview', {times: 1});
    await bulk.chooseCategory('Groceries');
    await expect(messages(page)).toHaveText("Couldn't find similar transactions.");
    expect(await countAfterToasts(page, messages(page))).toBe(1);
    await expect(bulk.save).toBeEnabled();
    await animationsSettled(bulk.sheet);
    const before = await boxOf(bulk.sheet);
    await retryInPlace(page, bulk.sheet, '**/bulk-category/preview');
    await expect(bulk.similar).toBeEnabled();
    await expect(messages(page)).toHaveCount(0);
    expect(layoutShifts(before, await boxOf(bulk.sheet))).toEqual([]);
  });

  for (const {what, url, choose, said} of [
    {
      what: 'tags',
      url: '**/tags',
      choose: async (bulk: Bulk) => bulk.tag.click(),
      said: "Couldn't load your tags. You're offline.",
    },
    {
      what: 'similar transactions',
      url: '**/bulk-category/preview',
      choose: async (bulk: Bulk) => bulk.chooseCategory('Groceries'),
      said: "Couldn't find similar transactions. You're offline.",
    },
  ])
    test(`when the connection drops while ${what} load, their place says so`, async ({
      page,
      context,
      bankData,
    }) => {
      await bakery(page, bankData, {});
      const release = await holdRequests(page, url, {then: (route) => route.abort()});
      await page.goto('/transactions');
      const bulk = bulkEditing(page);
      await bulk.start();
      await row(page, '-€12.40').open.click();
      try {
        await choose(bulk);
        await expect.poll(() => release.held.length).toBeGreaterThan(0);
        await context.setOffline(true);
      } finally {
        release();
      }
      await expect(messages(page)).toHaveText(said);
    });

  test('similar transactions tried again offline stay busy until they are found, back online too', async ({
    page,
    context,
    bankData,
  }) => {
    await bakery(page, bankData, {});
    await page.goto('/transactions');
    const bulk = bulkEditing(page);
    await bulk.start();
    await row(page, '-€12.40').open.click();
    await errorReply(page, '**/bulk-category/preview', {times: 1});
    await bulk.chooseCategory('Groceries');
    await expect(messages(page)).toHaveText("Couldn't find similar transactions.");
    const release = await holdRequests(page, '**/bulk-category/preview');
    const again = bulk.sheet.getByRole('button', {name: /^Try(ing)? again/});
    try {
      await context.setOffline(true);
      await again.press('Enter');
      const offline = "Couldn't find similar transactions. You're offline.";
      await expect(messages(page)).toHaveText(offline);
      await context.setOffline(false);
      await expect.poll(() => release.held.length).toBe(1);
      await expect(messages(page)).toHaveText(offline);
      await expect(again).toHaveAccessibleName('Trying again…');
      await expect(again).toBeFocused();
    } finally {
      release();
    }
    await expect(bulk.similar).toBeFocused();
    await expect(messages(page)).toHaveCount(0);
  });

  for (const {where, viewport} of [
    {where: 'on a phone', ...PHONE},
    {where: 'on a computer', ...DESKTOP},
  ])
    test(`${where}, Try again that finds no similar transactions hands focus to the button that saves`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize(viewport);
      await bakery(page, bankData, {});
      await page.goto('/transactions');
      const bulk = bulkEditing(page);
      await bulk.start();
      await row(page, '-€48.00').open.click();
      await errorReply(page, '**/bulk-category/preview', {times: 1});
      await bulk.chooseCategory('Shopping');
      await expect(messages(page)).toHaveText("Couldn't find similar transactions.");
      await retryInPlace(page, bulk.sheet, '**/bulk-category/preview');
      await expect(bulk.similar).toHaveAccessibleDescription('None from these merchants');
      await expect(bulk.save).toHaveAccessibleName('Update 1 transaction');
      await expect(bulk.save).toBeFocused();
    });

  test('similar transactions included before a second preview fails are neither shown nor changed', async ({
    page,
    bankData,
  }) => {
    await bakery(page, bankData, {category: 'SHOPPING', categoryStatus: 'COMPLETED'});
    await page.goto('/transactions?uncategorized=true');
    const bulk = bulkEditing(page);
    await bulk.start();
    await bulk.all.click();
    await bulk.chooseCategory('Groceries');
    await bulk.similar.click();
    await expect(bulk.similarRows).toHaveCount(1);
    await expect(bulk.save).toHaveAccessibleName('Update 4 transactions');
    await errorReply(page, '**/bulk-category/preview', {times: 1});
    await bankData({
      accounts: [
        {
          transactions: [
            {
              amount: '-3.00',
              bookingDate: '2026-08-01',
              description: 'Example Kiosk',
              counterpartyName: 'Example Kiosk',
              category: null,
              categoryStatus: 'FAILED',
            },
          ],
        },
      ],
    });
    await readListAgain(page);
    await expect(messages(page)).toHaveText("Couldn't find similar transactions.");
    expect(await countAfterToasts(page, messages(page))).toBe(1);
    await expect(bulk.similarRows).toHaveCount(0);
    await expect(bulk.save).toHaveAccessibleName('Update 4 transactions');
    const saved = page.waitForRequest(
      (request) => request.method() === 'PATCH' && request.url().endsWith('/bulk-category'),
    );
    await bulk.save.click();
    expect((await saved).postDataJSON()).toMatchObject({scope: 'SELECTED'});
    await expect(notice(page).root).toContainText('4 transactions changed to Groceries');
  });

  const openTagsInDetails = async (page: Page) => {
    const details = transactionDetails(page);
    await row(page, '-€12.40').open.click();
    await details.tags.click();
    return details.root;
  };

  for (const {where, device, open} of [
    {
      where: 'a bulk edit on a phone',
      device: PHONE,
      open: async (page: Page) => {
        const bulk = bulkEditing(page);
        await bulk.start();
        await row(page, '-€12.40').open.click();
        await bulk.tag.click();
        return bulk.sheet;
      },
    },
    {where: 'the details on a phone', device: PHONE, open: openTagsInDetails},
    {where: 'the details beside the list', device: DESKTOP, open: openTagsInDetails},
  ])
    test(`in ${where}, tags that load slowly or can’t load keep their room, say so once, and Try again waits there and hands focus to the first tag`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      await bakery(page, bankData, {tags: [{name: 'Example trip', color: 'blue'}]});
      let failing = true;
      const answer = await holdRequests(page, '**/tags', {
        method: 'GET',
        then: (route) => (failing ? fulfillError(route, 422) : route.fallback()),
      });
      await page.setViewportSize(device.viewport);
      await page.goto('/transactions');
      const layer = await open(page);
      const search = layer.getByRole('combobox', {name: 'Find or add a tag'});
      const footer = layer.getByRole('button', {name: /^(Choose a tag|Save tags)$/});
      const places = async () => {
        await animationsSettled(layer);
        return Promise.all([layer, search, footer].map(boxOf));
      };
      await expect(layer.getByText('Loading your tags')).toBeAttached();
      await expect(layer.getByText('No tags yet')).toHaveCount(0);
      const loading = await places();
      answer();
      await expect(messages(page)).toHaveText("Couldn't load your tags.", {timeout: 9000});
      expect(await countAfterToasts(page, messages(page))).toBe(1);
      expect(layoutShifts(loading, await places())).toEqual([]);
      failing = false;
      await retryInPlace(page, layer, '**/tags');
      await expect(layer.getByRole('option', {name: 'Example trip'})).toBeFocused();
      expect(layoutShifts(loading, await places())).toEqual([]);
    });

  test('on a phone without tags, tags that load on Try again hand focus to the search field', async ({
    page,
    bankData,
  }) => {
    await bakery(page, bankData, {tags: []});
    await page.setViewportSize(PHONE.viewport);
    let failing = true;
    await errorReply(page, '**/tags', {status: 422, method: 'GET', when: () => failing});
    await page.goto('/transactions');
    const details = await openTagsInDetails(page);
    const again = details.getByRole('button', {name: 'Try again'});
    await expect(again).toBeVisible({timeout: 9000});
    failing = false;
    await again.press('Enter');
    await expect(details.getByRole('combobox', {name: 'Find or add a tag'})).toBeFocused();
  });

  test('a new tag that can’t be made says so once on its button', async ({page, bankData}) => {
    await bakery(page, bankData, {});
    await page.goto('/transactions');
    const bulk = bulkEditing(page);
    await errorReply(page, '**/tags', {method: 'POST', times: 1});
    await addTrip(page);
    await expect(bulk.sheet.getByRole('button', {name: "Couldn't add · Try again"})).toBeVisible();
    await expect(messages(page)).toHaveText("Couldn't create the tag. Try again.");
    expect(await countAfterToasts(page, messages(page))).toBe(1);
  });

  test('a new tag that can’t be made says so once in a toast when the sheet is closed', async ({
    page,
    bankData,
  }) => {
    await bakery(page, bankData, {});
    await page.goto('/transactions');
    const bulk = bulkEditing(page);
    const later = await holdRequests(page, '**/tags', {
      method: 'POST',
      then: (route) => fulfillError(route, 500),
    });
    try {
      await addTrip(page);
      await expect.poll(() => later.held.length).toBe(1);
      await bulk.closeSheet();
    } finally {
      later();
    }
    await expect(messages(page)).toHaveText("Couldn't create the tag. Try again.");
    expect(await countAfterToasts(page, messages(page))).toBe(1);
  });
});

test.describe('keyboard focus when the sheet closes during a save', () => {
  test.use(DESKTOP);

  test('goes to the pressed action while saving, stays there when it can’t be confirmed, also offline, and to the action after a refusal', async ({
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
    await expect(bulk.count).toHaveText('Offline · Connect to check');
    await expect(bulk.state).toHaveAccessibleName('Check again');
    await expect(bulk.state).toHaveAttribute('aria-disabled', 'true');
    await expect(bulk.state).toBeFocused();
    await page.setViewportSize({width: 320, height: 700});
    await atLargeText(page, async () => {
      const [words, bar] = [await boxOf(bulk.count), await boxOf(bulk.bar)];
      expect(words.x + words.width).toBeLessThanOrEqual(bar.x + bar.width);
    });
    await page.setViewportSize(DESKTOP.viewport);
    await errorReply(page, TOTALS.url, REFUSED);
    reachable = true;
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await expect(messages(page)).toHaveText("Couldn't save the change. Nothing was changed.");
    expect(await countAfterToasts(page, messages(page))).toBe(1);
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
    await expect(messages(page)).toHaveText(UNCONFIRMED);
    expect(await countAfterToasts(page, messages(page))).toBe(1);
  });
});
