import type {Locator, Page} from '@playwright/test';
import {
  TAG_NAME_MAX_LENGTH,
  type TagWithCount,
  type TestBankTransactionInput,
} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  bulkEditing,
  expect,
  messages,
  notice,
  rowParts,
  test,
  transactionList,
  transactionsMenu,
} from '../../fixtures';
import {fulfillError, holdRequests} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {animationsSettled, atLargeText, boxOf, layoutShifts} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import type {BankData} from '../../utils/transaction-correction';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block', viewport: {width: 1280, height: 900}});

const TRIP = {name: 'Example trip', color: 'blue'} as const;
const REFUSED = "Couldn't save · Try again";
const TAX = {name: 'Tax', color: 'blue'} as const;
const LONGEST = {name: 'W'.repeat(TAG_NAME_MAX_LENGTH), color: 'pink'} as const;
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

async function categorizeElsewhere(page: Page, ids: string[]) {
  for (const id of ids) {
    const saved = await page.request.patch(`${API_URL}/bank-transactions/${id}/category`, {
      data: {category: 'GROCERIES'},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(saved.status()).toBe(200);
  }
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
  await bulk.start();
  await bulk.all.click();
  await expect(bulk.count).toHaveText('7 selected');
});

test('Back closes the open sheet, then ends selecting, then returns to the filter before, and saves nothing', async ({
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
  await bulk.start();
  await bulk.all.click();
  await bulk.totals.click();
  await expect(bulk.save).toHaveAccessibleName('Leave out 7 transactions');
  await page.goBack();
  await expect(bulk.sheet).toHaveCount(0);
  await expect(bulk.count).toHaveText('7 selected');
  await page.goBack();
  await expect(bulk.bar).toHaveCount(0);
  await expect(list.rows).toHaveCount(7);
  await page.goBack();
  await expect(list.rows).toHaveCount(3);
  await bulk.start();
  await expect(bulk.count).toHaveText('0 selected');
  await expect(bulk.sheet).toHaveCount(0);
  expect(writes).toEqual([]);
});

test('a selected transaction that gets a category elsewhere leaves the count with the list, and selecting ends once none is left, picked one by one or with All', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await withTransactions(
    bankData,
    payments(3, 'Example Cafe', () => ({category: null, categoryStatus: 'FAILED'})),
  );
  await page.goto(`/transactions?categories=${encodeURIComponent('["UNCATEGORIZED"]')}`);
  const {rows} = transactionList(page);
  const bulk = bulkEditing(page);
  await expect(rows).toHaveCount(3);
  for (const index of [0, 1]) {
    await rows.nth(index).hover();
    await rowParts(rows.nth(index)).select.click();
  }
  await expect(bulk.count).toHaveText('2 selected');
  const [first, ...others] = bankAccounts[0].transactionIds;
  await categorizeElsewhere(page, [first]);
  await readListAgain(page);
  await expect(rows).toHaveCount(2);
  await expect(bulk.count).toHaveText('1 selected');
  await rowParts(rows.first()).open.click();
  await expect(bulk.bar).toHaveCount(0);
  await expect(bulk.ended).toBeAttached();

  await bulk.start();
  await expect(bulk.ended).toHaveCount(0);
  await bulk.all.click();
  await expect(bulk.count).toHaveText('2 selected');
  await categorizeElsewhere(page, others);
  await readListAgain(page);
  await expect(rows).toHaveCount(0);
  await expect(bulk.bar).toHaveCount(0);
  await expect(bulk.ended).toBeAttached();
});

test('a sheet for everything that matches counts a transaction that arrives while it is open', async ({
  page,
  bankData,
}) => {
  await withTransactions(bankData, payments(3, 'Example Cafe'));
  await page.goto('/transactions?search=Cafe');
  const bulk = bulkEditing(page);
  await bulk.start();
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
    await bulk.start();
    for (const index of [0, 1]) await rowParts(rows.nth(index)).open.click();
    await bulk.chooseTag(TRIP.name);
    await bulk.save.click();
  };
  await tagFirstTwo();
  await expect(toast.root).toContainText('1 transaction tagged with Example trip');
  await tagFirstTwo();
  await expect(toast.root).toContainText('No transactions changed');
  expect(await countAfterToasts(page, toast.root)).toBe(1);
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
    await bulk.start();
    await bulk.all.click();
    const release = await holdRequests(page, /\/bank-transactions\/totals\?.*tagIds/);
    try {
      await bulk.chooseTag(TRIP.name);
      await expect(bulk.save).toHaveAccessibleName(`Tag ${matching} transactions`);
      await expect(bulk.sheet.getByText('Some may already have this tag')).toBeVisible();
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
  await bulk.start();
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

for (const {when, ready} of [
  {when: 'while it is saving', ready: async () => {}},
  {
    when: 'after it was refused',
    ready: async (save: Locator, refuse: () => void) => {
      refuse();
      await expect(save).toHaveAccessibleName(REFUSED);
    },
  },
])
  test(`a new tag that is ready ${when} changes nothing about the save pressed before it`, async ({
    page,
    bankData,
  }) => {
    await withTransactions(
      bankData,
      payments(3, 'Example Cafe', (index) => ({tags: index === 2 ? [WORK] : []})),
    );
    await page.goto('/transactions');
    const bulk = bulkEditing(page);
    await bulk.start();
    await rowParts(transactionList(page).rows.first()).open.click();
    await bulk.chooseTag(WORK.name);
    const creating = await holdRequests(page, '**/tags', {method: 'POST'});
    const saving = await holdRequests(page, '**/bulk-tag', {
      times: 1,
      then: (route) => fulfillError(route, 422),
    });
    const created = page.waitForResponse(
      (response) => response.url().endsWith('/tags') && response.request().method() === 'POST',
    );
    try {
      await page.getByRole('combobox', {name: 'Find or add a tag'}).fill('Example trip');
      await bulk.sheet.getByRole('button', {name: 'Add "Example trip"'}).click();
      await expect.poll(() => creating.held.length).toBe(1);
      await bulk.save.click();
      await expect.poll(() => saving.held.length).toBe(1);
      await ready(bulk.save, saving);
      creating();
      await created;
      await expect(bulk.option('Example trip')).toHaveAttribute('aria-selected', 'false');
    } finally {
      creating();
      saving();
    }
    await expect(bulk.save).toHaveAccessibleName(REFUSED);
    expect(await countAfterToasts(page, messages(page))).toBe(1);
    await bulk.save.click();
    await expect(notice(page).root).toContainText('1 transaction tagged with Example work');
  });

const placesIn =
  (sheet: Locator, ...parts: Locator[]) =>
  async () => {
    await animationsSettled(sheet);
    return Promise.all([sheet, sheet.getByRole('heading', {level: 2}), ...parts].map(boxOf));
  };

for (const width of [320, 390, 1280])
  test.describe(`at ${width}px, nothing in a sheet moves`, () => {
    test.use({viewport: {width, height: 844}});

    const selectTwo = async (page: Page, bankData: BankData) => {
      await withTransactions(
        bankData,
        payments(4, 'Example Cafe', (index) => ({leftOutOfTotals: index === 0})),
      );
      await page.goto('/transactions');
      const bulk = bulkEditing(page);
      await bulk.start();
      for (const index of [0, 1])
        await rowParts(transactionList(page).rows.nth(index)).open.click();
      return bulk;
    };

    test('when the similar transactions arrive', async ({page, bankData}) => {
      const bulk = await selectTwo(page, bankData);
      const places = placesIn(bulk.sheet, bulk.save);
      const release = await holdRequests(page, '**/bulk-category/preview');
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
    });

    test('when the similar transactions to change are read again, and nothing can be saved meanwhile', async ({
      page,
      bankData,
    }) => {
      const uncategorized = {category: null, categoryStatus: 'FAILED'} as const;
      await withTransactions(bankData, [
        ...payments(2, 'Example Cafe', () => uncategorized),
        ...payments(2, 'Example Cafe'),
      ]);
      await page.goto('/transactions?uncategorized=true');
      const bulk = bulkEditing(page);
      await bulk.start();
      await bulk.all.click();
      await bulk.chooseCategory('Groceries');
      await bulk.similar.click();
      await expect(bulk.save).toHaveAccessibleName('Update 4 transactions');
      const places = placesIn(bulk.sheet, bulk.save, bulk.similarRows.last());
      const before = await places();
      const release = await holdRequests(page, '**/bulk-category/preview');
      try {
        await withTransactions(
          bankData,
          payments(1, 'Example Cafe', () => uncategorized),
        );
        await readListAgain(page);
        await expect.poll(() => release.held.length).toBe(1);
        await expect(bulk.save).toBeDisabled();
        await expect(bulk.similarRows).toHaveCount(2);
        expect(layoutShifts(before, await places())).toEqual([]);
      } finally {
        release();
      }
      await expect(bulk.save).toHaveAccessibleName('Update 5 transactions');
      await expect(bulk.save).toBeEnabled();
      expect(layoutShifts(before, await places())).toEqual([]);
    });

    test('when the way to count changes', async ({page, bankData}) => {
      const bulk = await selectTwo(page, bankData);
      await bulk.totals.click();
      const places = placesIn(
        bulk.sheet,
        bulk.save,
        bulk.sheet.getByRole('tab', {name: 'Leave out'}),
      );
      const before = await places();
      await bulk.sheet.getByRole('tab', {name: 'Count again'}).click();
      await expect(bulk.save).toHaveAccessibleName('Count 2 transactions again');
      expect(layoutShifts(before, await places())).toEqual([]);
    });
  });

for (const width of [320, 390, 1000, 1440])
  for (const {size, at} of [
    {size: 'normal', at: (_page: Page, check: () => Promise<void>) => check()},
    {size: 'large', at: atLargeText},
  ])
    test(`at ${width}px with ${size} text, the tag sheet keeps its size while it counts who has the tag`, async ({
      page,
      bankData,
    }) => {
      await page.setViewportSize({width, height: 844});
      await withTransactions(
        bankData,
        payments(60, 'Example Cafe', (index) => ({tags: index % 2 === 0 ? [TAX] : [LONGEST]})),
      );
      await page.goto('/transactions');
      const bulk = bulkEditing(page);
      const search = page.getByRole('combobox', {name: 'Find or add a tag'});
      const places = placesIn(
        bulk.sheet,
        bulk.save,
        search,
        bulk.sheet.getByRole('option').first(),
        bulk.sheet.getByRole('option').last(),
      );
      await bulk.start();
      await bulk.all.click();
      await at(page, async () => {
        await bulk.tag.click();
        const choosing = await places();
        for (const tag of [TAX, LONGEST]) {
          const release = await holdRequests(page, /\/bank-transactions\/totals\?.*tagIds/);
          try {
            await bulk.option(tag.name).click();
            await expect(bulk.sheet).toContainText('Some may already have this tag');
            expect(layoutShifts(choosing, await places())).toEqual([]);
          } finally {
            release();
          }
          await expect(bulk.sheet).toContainText('30 already have this tag');
          expect(layoutShifts(choosing, await places())).toEqual([]);
        }
      });
    });

const fromTop = async (sheet: Locator, text: string) => {
  await animationsSettled(sheet);
  return (await boxOf(sheet.getByText(text).first())).y - (await boxOf(sheet)).y;
};

for (const {width, category} of [
  {width: 390, category: 85},
  {width: 1440, category: 77},
])
  test.describe(`at ${width}px, under the sheet's title`, () => {
    test.use({viewport: {width, height: 900}});

    const selectOne = async (page: Page, bankData: BankData) => {
      await withTransactions(bankData, payments(2, 'Example Cafe'));
      await page.goto('/transactions');
      const bulk = bulkEditing(page);
      await bulk.start();
      await rowParts(transactionList(page).rows.first()).open.click();
      return bulk;
    };

    test('the category to review starts at its set height', async ({page, bankData}) => {
      const bulk = await selectOne(page, bankData);
      await bulk.chooseCategory('Groceries');
      expect(Math.abs((await fromTop(bulk.sheet, 'Groceries')) - category)).toBeLessThan(1);
    });

    test('the search starts at the same height to find a tag as to find a category', async ({
      page,
      bankData,
    }) => {
      const bulk = await selectOne(page, bankData);
      const searchTop = async (name: string) => {
        await animationsSettled(bulk.sheet);
        const search = bulk.sheet.getByRole('combobox', {name});
        return (await boxOf(search)).y - (await boxOf(bulk.sheet)).y;
      };
      await bulk.category.click();
      const category = await searchTop('Find category');
      await bulk.closeSheet();
      await bulk.tag.click();
      expect(Math.abs((await searchTop('Find or add a tag')) - category)).toBeLessThan(1);
    });
  });
