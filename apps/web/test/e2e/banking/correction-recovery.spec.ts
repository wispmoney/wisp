import type {Page, Request} from '@playwright/test';
import type {BankTransactionCategoryUpdate} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  selectionDock,
  test,
  transactionDetails,
} from '../../fixtures';
import {errorReply, loseConnection, loseReplies} from '../../utils/api-mocks';
import {skipClock} from '../../utils/clock';
import {animationsSettled, layoutShifts} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {
  FOLLOWED,
  MANUAL,
  REFUSED,
  UNCATEGORIZED,
  bakery,
  correctionUrl,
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
    unconfirmed: "Couldn't confirm the change",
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
    unconfirmed: "Couldn't confirm whether the change was saved. Try again.",
  },
  {
    change: 'leaving out of totals',
    url: '**/bank-transactions/bulk-left-out-of-totals',
    apply: async () => {},
    send: (page: Page) => selectionDock(page).root.getByRole('button', {name: 'Leave out'}).click(),
    saved: '1 left out of totals',
    unconfirmed: "Couldn't confirm whether the change was saved. Try again.",
  },
];

for (const {change, url, apply, send, saved, unconfirmed} of BULK_CHANGES)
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
    for (const amount of ['-€12.40', '-€8.10']) await row(page, amount).select.click();
    await apply(page);
    const lost = await loseReplies(page, url, {times: 2});
    await send(page);
    await expect(page.getByText(unconfirmed)).toBeVisible();
    await expect(page.getByText(/Nothing changed/)).toHaveCount(0);

    const again = page.waitForRequest(url);
    await send(page);
    expect((await again).postDataJSON()).toEqual(lost[0].postDataJSON());
    await expect(page.getByText(saved)).toBeVisible();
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
});
