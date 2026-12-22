import type {Page} from '@playwright/test';
import type {TagWithCount, TestBankTransactionInput} from '@wisp/contracts';

import {
  API_URL,
  bulkEditing,
  expect,
  notice,
  rowParts,
  test,
  transactionList,
  transactionsMenu,
} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import type {BankData} from '../../utils/transaction-correction';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block', viewport: {width: 1280, height: 900}});

const TRIP = {name: 'Example trip', color: 'blue'} as const;
const WORK = {name: 'Example work', color: 'teal'} as const;

const payments = (
  count: number,
  name: string,
  overrides: (index: number) => Partial<TestBankTransactionInput> = () => ({}),
) =>
  Array.from({length: count}, (_, index) => ({
    amount: '-12.00',
    bookingDate: new Date(Date.UTC(2026, 7, 31 - index)).toISOString().slice(0, 10),
    description: name,
    counterpartyName: name,
    category: 'SHOPPING' as const,
    categoryStatus: 'COMPLETED' as const,
    categorySource: 'AI' as const,
    ...overrides(index),
  }));

const withTransactions = (bankData: BankData, transactions: TestBankTransactionInput[]) =>
  bankData({accounts: [{transactions}]});

async function readListAgain(page: Page) {
  const read = page.waitForResponse(/\/bank-transactions\?/);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', {bubbles: true})));
  await read;
  await nextFrames(page);
}

function recordWrites(page: Page) {
  const writes: string[] = [];
  page.on('request', (request) => {
    if (request.method() === 'PATCH') writes.push(request.url());
  });
  return writes;
}

test('while the list of another filter loads nothing can be selected, and then All counts the new list', async ({
  page,
  bankData,
}) => {
  await withTransactions(bankData, [
    ...payments(3, 'Example Cafe'),
    ...payments(7, 'Example Bookshop'),
  ]);
  await page.goto('/transactions?search=Cafe');
  const list = transactionList(page);
  const bulk = bulkEditing(page);
  const menu = transactionsMenu(page);
  await expect(list.rows).toHaveCount(3);
  const release = await holdRequests(page, /\/bank-transactions\?/);
  try {
    await list.search.fill('Bookshop');
    await expect.poll(() => release.held.length).toBe(1);
    await expect(list.rows).toHaveCount(3);
    await expect(bulk.start).toBeDisabled();
    await rowParts(list.rows.first()).root.hover();
    const circle = await boxOf(rowParts(list.rows.first()).select);
    await page.mouse.click(circle.x + circle.width / 2, circle.y + circle.height / 2);
    await rowParts(list.rows.first()).open.focus();
    await page.keyboard.press('Shift+Space');
    await menu.open();
    await expect(menu.select).toBeDisabled();
    await page.keyboard.press('Escape');
    await nextFrames(page);
    await expect(bulk.bar).toHaveCount(0);
  } finally {
    release();
  }
  await expect(list.rows).toHaveCount(7);
  await bulk.start.click();
  await bulk.all.click();
  await expect(bulk.count).toHaveText('7 selected');
});

test('Back to another filter while a sheet is open closes it with its selection and saves nothing', async ({
  page,
  bankData,
}) => {
  await withTransactions(bankData, [
    ...payments(3, 'Example Cafe'),
    ...payments(7, 'Example Bookshop'),
  ]);
  await page.goto('/transactions?search=Cafe');
  const list = transactionList(page);
  const bulk = bulkEditing(page);
  const writes = recordWrites(page);
  await expect(list.rows).toHaveCount(3);
  await list.search.fill('Bookshop');
  await expect(list.rows).toHaveCount(7);
  await bulk.start.click();
  await bulk.all.click();
  await bulk.totals.click();
  await expect(bulk.save).toHaveAccessibleName('Leave out 7 transactions');
  await page.goBack();
  await expect(bulk.sheet).toHaveCount(0);
  await expect(bulk.bar).toHaveCount(0);
  await expect(list.rows).toHaveCount(3);
  await bulk.start.click();
  await expect(bulk.count).toHaveText('0 selected');
  await expect(bulk.sheet).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('a sheet for everything that matches counts a transaction that arrives while it is open', async ({
  page,
  bankData,
}) => {
  await withTransactions(bankData, payments(3, 'Example Cafe'));
  await page.goto('/transactions?search=Cafe');
  const bulk = bulkEditing(page);
  await bulk.start.click();
  await bulk.all.click();
  await bulk.totals.click();
  await expect(bulk.save).toHaveAccessibleName('Leave out 3 transactions');
  await withTransactions(bankData, payments(1, 'Example Cafe'));
  await readListAgain(page);
  await expect(bulk.save).toHaveAccessibleName('Leave out 4 transactions');
  await expect(bulk.sheet).toContainText('and 1 more');
  await bulk.save.click();
  await expect(notice(page).root).toContainText('4 transactions left out of totals');
});

test('an edit that changes nothing keeps Undo for the one before it, in the toast and the menu', async ({
  page,
  bankData,
}) => {
  await withTransactions(
    bankData,
    payments(3, 'Example Cafe', (index) => ({tags: index === 0 ? [TRIP] : []})),
  );
  await page.goto('/transactions');
  const {rows} = transactionList(page);
  const bulk = bulkEditing(page);
  const toast = notice(page);
  const tagFirstTwo = async () => {
    await bulk.start.click();
    for (const index of [0, 1]) await rowParts(rows.nth(index)).open.click();
    await bulk.chooseTag(TRIP.name);
    await bulk.save.click();
  };
  await tagFirstTwo();
  await expect(toast.root).toContainText('1 transaction tagged with Example trip');
  await tagFirstTwo();
  await expect(toast.root).toContainText('No transactions changed');
  await expect(toast.root).toHaveCount(1);
  const menu = transactionsMenu(page);
  await menu.open();
  await expect(menu.undo).toBeVisible();
  await page.keyboard.press('Escape');
  await toast.undoLast.click();
  await expect(toast.root).toHaveText('Change undone');
  await expect(rowParts(rows.nth(1)).open).not.toHaveAccessibleName(/tagged/);
  await expect(rowParts(rows.nth(0)).open).toHaveAccessibleName(/tagged Example trip/);
});

for (const {under, address, matching, already} of [
  {under: 'a search', address: () => '?search=Cafe', matching: 60, already: 21},
  {
    under: 'a filter for another tag',
    address: (work: string) => `?tagIds=${encodeURIComponent(JSON.stringify([work]))}`,
    matching: 55,
    already: 16,
  },
])
  test(`under ${under}, the tag step counts the rows past the loaded ones that have the tag already`, async ({
    page,
    bankData,
  }) => {
    await withTransactions(
      bankData,
      payments(60, 'Example Cafe', (index) => ({
        tags: [...(index >= 5 ? [WORK] : []), ...(index < 5 || index >= 44 ? [TRIP] : [])],
      })),
    );
    const tags = (await (await page.request.get(`${API_URL}/tags`)).json()) as TagWithCount[];
    await page.goto(`/transactions${address(tags.find(({name}) => name === WORK.name)!.id)}`);
    const bulk = bulkEditing(page);
    await expect(transactionList(page).rows).toHaveCount(50);
    await bulk.start.click();
    await bulk.all.click();
    const release = await holdRequests(page, /\/bank-transactions\/totals\?.*tagIds/);
    try {
      await bulk.chooseTag(TRIP.name);
      await expect(bulk.sheet).toContainText(
        `${matching} matching transactions · some may already have this tag`,
      );
    } finally {
      release();
    }
    await expect(bulk.sheet).toContainText(`${already} already have this tag`);
    await bulk.save.click();
    await expect(notice(page).root).toContainText(
      `${matching - already} transactions tagged with Example trip`,
    );
  });

test('a new tag whose answer is slow does not replace the tag chosen meanwhile', async ({
  page,
  bankData,
}) => {
  await withTransactions(
    bankData,
    payments(3, 'Example Cafe', (index) => ({tags: index === 2 ? [WORK] : []})),
  );
  await page.goto('/transactions');
  const bulk = bulkEditing(page);
  await bulk.start.click();
  await rowParts(transactionList(page).rows.first()).open.click();
  await bulk.tag.click();
  const search = page.getByRole('combobox', {name: 'Find or add a tag'});
  const release = await holdRequests(page, '**/tags', {method: 'POST'});
  const created = page.waitForResponse(
    (response) => response.url().endsWith('/tags') && response.request().method() === 'POST',
  );
  try {
    await search.fill('Example trip');
    await bulk.sheet.getByRole('button', {name: 'Add "Example trip"'}).click();
    await expect.poll(() => release.held.length).toBe(1);
    await search.fill('');
    await bulk.option(WORK.name).click();
  } finally {
    release();
  }
  await created;
  await expect(bulk.option('Example trip')).toBeVisible();
  await expect(bulk.option(WORK.name)).toHaveAttribute('aria-selected', 'true');
  await bulk.save.click();
  await expect(notice(page).root).toContainText('1 transaction tagged with Example work');
});

for (const width of [320, 390, 1280])
  test(`at ${width}px, nothing in a sheet moves when the similar transactions arrive or the way to count changes`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    await withTransactions(
      bankData,
      payments(4, 'Example Cafe', (index) => ({leftOutOfTotals: index === 0})),
    );
    await page.goto('/transactions');
    const {rows} = transactionList(page);
    const bulk = bulkEditing(page);
    await bulk.start.click();
    for (const index of [0, 1]) await rowParts(rows.nth(index)).open.click();
    const release = await holdRequests(page, '**/bulk-category/preview');
    const parts = [bulk.sheet, bulk.sheet.getByRole('heading', {level: 2}), bulk.save];
    const places = async () => {
      await animationsSettled(bulk.sheet);
      return Promise.all(parts.map(boxOf));
    };
    let loading;
    try {
      await bulk.chooseCategory('Groceries');
      await expect(bulk.similar).toBeDisabled();
      loading = await places();
    } finally {
      release();
    }
    await expect(bulk.similar).toBeEnabled();
    expect(layoutShifts(loading, await places())).toEqual([]);
    await bulk.closeSheet();

    await bulk.totals.click();
    const leave = bulk.sheet.getByRole('tab', {name: 'Leave out'});
    parts.push(leave);
    const before = await places();
    await bulk.sheet.getByRole('tab', {name: 'Count again'}).click();
    await expect(bulk.save).toHaveAccessibleName('Count 2 transactions again');
    expect(layoutShifts(before, await places())).toEqual([]);
  });
