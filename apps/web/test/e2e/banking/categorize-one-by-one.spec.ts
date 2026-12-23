import type {Locator, Page, Request} from '@playwright/test';
import {
  BANK_TRANSACTION_CATEGORIES,
  type BankTransaction,
  type BankTransactionCategory,
  type BankTransactionCategoryImpact,
  type TestBankDataRequest,
  type TestBankDataResponse,
} from '@wisp/contracts';

import {TODAY, history, shopRow} from '../../data/test-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  categorizeWalk,
  expect,
  test,
  transactionDetails,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {aiReply, errorReply, fulfillJson, rateLimited} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  brokenAmounts,
  expectNoHorizontalOverflow,
  expectOnCard,
  expectOnPaper,
  expectTheme,
  storeTheme,
} from '../../utils/layout';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {recordSavedCategoryWrites} from '../../utils/transaction-category';
import {REFUSED} from '../../utils/transaction-correction';
import {
  filterChip,
  showUncategorized,
  transactionsUncategorized,
} from '../../utils/transaction-filters';

test.use({timezoneId: 'Europe/Amsterdam'});

const api = (path: string) => `${API_URL}${path}`;
const uncategorized = (request: Request) =>
  /\/bank-transactions\?/.test(request.url()) && request.url().includes('uncategorized');

async function allRows(page: Page) {
  const rows: BankTransaction[] = [];
  for (let pageIndex = 0; ; pageIndex++) {
    const response = await page.request.get(
      api(`/bank-transactions?pagination[pageIndex]=${pageIndex}&pagination[pageSize]=100`),
      {headers: APP_ORIGIN_HEADERS},
    );
    const {transactions, total} = (await response.json()) as {
      transactions: BankTransaction[];
      total: number;
    };
    rows.push(...transactions);
    if (rows.length >= total || transactions.length === 0) return rows;
  }
}

async function offerRecheck(page: Page) {
  await aiReply(page, /\/bank-transactions\/[\da-f-]{36}\/category-impact\?/, async (route) => {
    const id = /\/bank-transactions\/([\da-f-]{36})\//.exec(route.request().url())?.[1];
    const rows = await allRows(page);
    const corrected = rows.find((candidate) => candidate.id === id)!;
    const others = rows.filter(
      (candidate) =>
        candidate.id !== id && candidate.displayDescription === corrected.displayDescription,
    );
    return fulfillJson<BankTransactionCategoryImpact>(route, {
      action: 'RECHECK',
      category: null,
      total: others.length,
      transactions: others.map((other) => ({
        id: other.id,
        date: other.date,
        transactionDate: other.transactionDate,
        bookingDate: other.bookingDate,
        displayDescription: other.displayDescription,
        amount: other.amount,
        currency: other.currency,
        amountInBaseCurrency: other.amountInBaseCurrency,
        category: other.category,
        categoryStatus: other.categoryStatus,
        categorySource: other.categorySource,
        leftOutOfTotals: other.leftOutOfTotals,
        bankAccountHidden: other.bankAccountHidden,
      })),
    });
  });
}

const idsOf = (data: TestBankDataResponse) => data.bankAccounts[0].transactionIds;

function sameMerchantHistory() {
  const rows = history();
  rows[4] = {...rows[4], description: rows[1].description, bookingDate: '2026-11-09'};
  return rows;
}

async function openWalkOnPhone(page: Page) {
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  await showUncategorized(page);
  await expect(transactionList(page).rows).toHaveCount(3);
  await transactionList(page).categorize.click();
  return categorizeWalk(page);
}

async function openWalkOnDesktop(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  const longDescription = Array.from(
    {length: 8},
    (_, line) => `SEPA Overboeking ${line + 1} Example Shop Omschrijving: order 0000${line}`,
  ).join('\n');
  const rows = history().map((candidate) => ({
    ...candidate,
    description: longDescription,
    counterpartyName: candidate.description,
  }));
  rows[1] = {...rows[1], categorySuggestions: ['GROCERIES', 'EATING_OUT']};
  rows[4] = {...rows[4], counterpartyName: rows[1].counterpartyName, bookingDate: '2026-11-09'};
  rows[7] = {...rows[7], counterpartyName: rows[1].counterpartyName};
  const ids = idsOf(await bankData({accounts: [{transactions: rows}]}));
  const writes = recordSavedCategoryWrites(page);
  const list = transactionList(page);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 1440, height: 900});
  return {ids, writes, list, walk: categorizeWalk(page)};
}

test('on a desktop, Categorize is a narrow dialog in both themes, suggestions first', async ({
  page,
  bankData,
}) => {
  const {list, walk} = await openWalkOnDesktop(page, bankData);
  await storeTheme(page, 'light');
  await page.goto('/transactions?uncategorized=true');
  await expectTheme(page, 'light');
  await expect(list.rows).toHaveCount(3);
  await list.categorize.click();
  await expect(walk.root).toHaveRole('dialog');
  await expect(walk.progress).toHaveText('1 of 3');
  await animationsSettled(walk.root);
  await expectOnCard(walk.root);
  await storeTheme(page, 'dark');
  await page.reload();
  await expectTheme(page, 'dark');
  await expect(walk.progress).toHaveText('1 of 3');
  await animationsSettled(walk.root);
  await expectOnCard(walk.root);
  await expect(walk.suggested.getByRole('button')).toHaveText(['Groceries', 'Eating out']);
  const everyday = walk.categories.getByRole('list', {name: 'Categories'}).getByRole('button');
  const [walkBox, cardBox, descriptionBox, first, second] = await Promise.all([
    boxOf(walk.root),
    boxOf(walk.card),
    boxOf(walk.description),
    boxOf(everyday.nth(0)),
    boxOf(everyday.nth(1)),
  ]);
  expect(walkBox.width).toBeLessThan(500);
  expect(descriptionBox.height).toBeLessThanOrEqual(44);
  expect(second.x).toBe(first.x);
  expect(second.y).toBeGreaterThan(first.y);
  const categoriesBox = walk.categories.locator('[data-radix-scroll-area-viewport]');
  await categoriesBox.hover();
  await page.mouse.wheel(0, 200);
  await expect.poll(() => categoriesBox.evaluate((box) => box.scrollTop)).toBeGreaterThan(0);
  expect((await boxOf(walk.card)).y).toBe(cardBox.y);
});

test('on a desktop, the arrow keys step through the payments to categorize after a reload', async ({
  page,
  bankData,
}) => {
  const {list, walk} = await openWalkOnDesktop(page, bankData);
  await page.goto('/transactions?uncategorized=true');
  await expect(list.rows).toHaveCount(3);
  await list.categorize.click();
  await expect(walk.progress).toHaveText('1 of 3');
  await page.reload();
  await expect(walk.progress).toHaveText('1 of 3');
  await page.keyboard.press('ArrowRight');
  await expect(walk.progress).toHaveText('2 of 3');
  await page.keyboard.press('ArrowLeft');
  await expect(walk.progress).toHaveText('1 of 3');
  await expect(walk.close).not.toBeFocused();
});

test('on a desktop, a number key picks a category only outside the search', async ({
  page,
  bankData,
}) => {
  const {writes, list, walk} = await openWalkOnDesktop(page, bankData);
  await page.goto('/transactions?uncategorized=true');
  await expect(list.rows).toHaveCount(3);
  await list.categorize.click();
  await expect(walk.progress).toHaveText('1 of 3');
  await walk.search.fill('tax');
  await expect(walk.suggested).toHaveCount(0);
  await walk.categories.getByRole('button', {name: 'Taxes and government'}).focus();
  await page.keyboard.press('2');
  await walk.search.fill('');
  await expect(walk.suggested).toBeVisible();
  expect(writes).toEqual([]);
  await walk.card.click();
  await page.keyboard.press('2');
  const asking = walk.question('Move other Example Shop 2 payments to Eating out too?');
  await expect(asking).toBeVisible();
  await expect(walk.card).toBeVisible();
});

test('on a desktop, Escape on the question about the other payments saves nothing, and the number key asks again', async ({
  page,
  bankData,
}) => {
  const {writes, list, walk} = await openWalkOnDesktop(page, bankData);
  await page.goto('/transactions?uncategorized=true');
  await expect(list.rows).toHaveCount(3);
  await list.categorize.click();
  await expect(walk.progress).toHaveText('1 of 3');
  await walk.card.click();
  await page.keyboard.press('2');
  const asking = walk.question('Move other Example Shop 2 payments to Eating out too?');
  await expect(asking).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(asking).toHaveCount(0);
  await expect(walk.root).toBeVisible();
  expect(writes).toEqual([]);
  await page.keyboard.press('2');
  await expect(asking).toBeVisible();
});

test('on a desktop, Categorize moves only the ticked other payments, and closes to the rows left', async ({
  page,
  bankData,
}) => {
  const {ids, writes, list, walk} = await openWalkOnDesktop(page, bankData);
  await page.goto('/transactions?uncategorized=true');
  await expect(list.rows).toHaveCount(3);
  await list.categorize.click();
  await expect(walk.progress).toHaveText('1 of 3');
  await walk.card.click();
  const asking = walk.question('Move other Example Shop 2 payments to Eating out too?');
  await page.keyboard.press('2');
  await expect(asking.getByRole('button', {name: 'Move all 2 to Eating out'})).toBeVisible();
  await asking.getByRole('checkbox', {name: 'Groceries to Eating out'}).click();
  await asking.getByRole('button', {name: 'Move 1 to Eating out'}).click();
  await expect(walk.progress).toHaveText('3 of 3');
  expect(writes).toEqual([{id: ids[1], category: 'EATING_OUT', applyToTransactionIds: [ids[4]]}]);
  await expect(async () => {
    await page.keyboard.press('ArrowRight');
    await expect(walk.done).toBeVisible({timeout: 500});
  }).toPass();
  await page.keyboard.press('Escape');
  await expect(walk.root).toHaveCount(0);
  await expect(list.rows).toHaveCount(1);
  await page.goBack();
  await expect(page).not.toHaveURL(/\/transactions/);
});

test('on a desktop, All done scrolls inside a short window', async ({page, bankData}) => {
  const {list, walk} = await openWalkOnDesktop(page, bankData);
  await page.goto('/transactions?uncategorized=true');
  await expect(list.rows).toHaveCount(3);
  await list.categorize.click();
  for (const progress of ['1 of 3', '2 of 3', '3 of 3']) {
    await expect(walk.progress).toHaveText(progress);
    await walk.skip.click();
  }
  await expect(walk.done).toBeVisible();
  await page.setViewportSize({width: 1440, height: 320});
  await expect
    .poll(() =>
      walk.done.evaluate((element) => {
        let scroller = element.parentElement;
        while (scroller && scroller.scrollHeight <= scroller.clientHeight)
          scroller = scroller.parentElement;
        return (
          scroller?.parentElement?.querySelector(':scope > [data-orientation=vertical]') != null
        );
      }),
    )
    .toBe(true);
});

test('on a phone, a row opens in a drawer that a reload keeps, in both themes, and Escape takes it out of the address', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: sameMerchantHistory()}]});
  const list = transactionList(page);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 390, height: 844});
  await storeTheme(page, 'light');
  await page.goto('/transactions');
  await expectTheme(page, 'light');
  await expect(list.rows).toHaveCount(50);
  await expect(page.getByRole('complementary')).toHaveCount(0);

  await transactionRow(page, 'Example Shop 3').open.click();
  const details = transactionDetails(page);
  await expect(details.heading('Example Shop 3')).toBeVisible();
  await animationsSettled(details.root);
  await expectOnPaper(details.root);
  await storeTheme(page, 'dark');
  await page.reload();
  await expect(details.heading('Example Shop 3')).toBeVisible();
  await expectTheme(page, 'dark');
  await animationsSettled(details.root);
  await expectOnPaper(details.root);
  await page.keyboard.press('Escape');
  await expect(details.root).toBeHidden();
  await expect(page).not.toHaveURL(/transactionId/);
});

test('on a phone, Categorize opens from the uncategorized rows, and Back and Forward after closing it step through the filter without reopening it', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: sameMerchantHistory()}]});
  const list = transactionList(page);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  await expect(list.rows).toHaveCount(50);
  const uncategorizedFilter = filterChip(page, 'Uncategorized');
  await showUncategorized(page);
  await expect(list.rows).toHaveCount(3);
  await expect(list.summary).toHaveText(/^3 transactions · /);

  await list.categorize.click();
  const walk = categorizeWalk(page);
  await expect(walk.progress).toHaveText('1 of 3');
  await walk.close.click();
  await expect(walk.root).toBeHidden();
  await page.goBack();
  await expect(uncategorizedFilter).toHaveCount(0);
  await expect(walk.root).toBeHidden();
  await page.goForward();
  await expect(uncategorizedFilter).toBeVisible();
  await expect(walk.root).toBeHidden();
  await list.categorize.click();
  await expect(walk.progress).toHaveText('1 of 3');
});

test('on a phone, Categorize lists every category but Uncategorized, and a search narrows them', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: sameMerchantHistory()}]});
  await storeTheme(page, 'dark');
  const walk = await openWalkOnPhone(page);
  await expectTheme(page, 'dark');
  await expect(walk.progress).toHaveText('1 of 3');
  await animationsSettled(walk.root);
  await expectOnCard(walk.root);
  await expect(walk.card.getByRole('heading', {name: 'Example Shop 2'})).toBeVisible();
  await expect(walk.categories.getByRole('listitem')).toHaveCount(
    BANK_TRANSACTION_CATEGORIES.length - 1,
  );
  await expect(walk.categories.getByRole('listitem').first()).toHaveText('Housing and utilities');
  await expect(walk.categories.getByRole('button', {name: 'Uncategorized'})).toHaveCount(0);
  await expect(walk.suggested).toHaveCount(0);
  await expect(walk.search).not.toBeFocused();
  await walk.search.fill('tax');
  await expect(walk.categories.getByRole('listitem')).toHaveText(['Taxes and government']);
});

test('on a phone, Skip moves on to the next payment, shown with its date and account', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [{name: 'A. Example', details: 'Joint savings', transactions: sameMerchantHistory()}],
  });
  const walk = await openWalkOnPhone(page);
  await expect(walk.progress).toHaveText('1 of 3');
  await expect(walk.previous).toBeDisabled();
  await walk.skip.click();
  await expect(walk.progress).toHaveText('2 of 3');
  await expect(walk.card.getByRole('heading', {name: 'Example Shop 2'})).toBeVisible();
  await expect(walk.card.getByText(/ · Joint savings$/)).toBeVisible();
});

const otherPaymentQuestion = (walk: ReturnType<typeof categorizeWalk>, category: string) =>
  walk.question(`Move the other Example Shop 2 payment to ${category} too?`);

test('on a phone, Cancel on the question about the other payment leaves the category unpicked and saves nothing', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: sameMerchantHistory()}]});
  const writes = recordSavedCategoryWrites(page);
  const walk = await openWalkOnPhone(page);
  await walk.skip.click();
  await expect(walk.progress).toHaveText('2 of 3');

  const groceries = walk.categories.getByRole('button', {name: 'Groceries'});
  const question = otherPaymentQuestion(walk, 'Groceries');
  await groceries.click();
  await expect(question).toBeVisible();
  await expect(walk.card).toBeVisible();
  await expect(walk.categories).toHaveCount(0);
  await question.getByRole('button', {name: 'Cancel'}).click();
  await expect(question).toHaveCount(0);
  await expect(groceries).not.toHaveAttribute('aria-current', 'true');
  expect(writes).toEqual([]);
});

test('on a phone, Escape on the question about the other payment closes only the question and saves nothing', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: sameMerchantHistory()}]});
  const writes = recordSavedCategoryWrites(page);
  const walk = await openWalkOnPhone(page);
  await walk.skip.click();
  await expect(walk.progress).toHaveText('2 of 3');
  const question = otherPaymentQuestion(walk, 'Eating out');
  await walk.categories.getByRole('button', {name: 'Eating out'}).click();
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toHaveCount(0);
  await expect(walk.root).toBeVisible();
  expect(writes).toEqual([]);
});

test('on a phone, Categorize moves both payments, Previous shows them sorted, and All done goes back to the row left', async ({
  page,
  bankData,
}) => {
  const ids = idsOf(await bankData({accounts: [{transactions: sameMerchantHistory()}]}));
  const writes = recordSavedCategoryWrites(page);
  const list = transactionList(page);
  const walk = await openWalkOnPhone(page);
  await walk.skip.click();
  await expect(walk.progress).toHaveText('2 of 3');

  const groceries = walk.categories.getByRole('button', {name: 'Groceries'});
  await groceries.click();
  await otherPaymentQuestion(walk, 'Groceries')
    .getByRole('button', {name: 'Move both to Groceries'})
    .click();
  await expect(walk.progress).toHaveText('3 of 3');
  expect(writes).toEqual([{id: ids[4], category: 'GROCERIES', applyToTransactionIds: [ids[1]]}]);

  for (const position of ['2 of 3', '1 of 3']) {
    await walk.previous.click();
    await expect(walk.progress).toHaveText(position);
    await expect(walk.card.getByRole('heading', {name: 'Example Shop 2'})).toBeVisible();
    await expect(groceries).toHaveAttribute('aria-current', 'true');
  }
  await walk.next.click();
  await walk.next.click();
  await expect(walk.progress).toHaveText('3 of 3');
  expect(writes).toHaveLength(1);

  await expect(walk.card.getByRole('heading', {name: 'Example Shop 6'})).toBeVisible();
  await expect(walk.categories.getByRole('listitem').first()).toHaveText('Income');
  await walk.skip.click();

  await expect(walk.root.getByRole('heading', {name: 'All done'})).toBeVisible();
  await expect(walk.root).toContainText('2 sorted · 1 skipped, still uncategorized');
  await walk.root.getByRole('button', {name: 'Back to Transactions'}).click();
  await expect(walk.root).toBeHidden();
  await expect(transactionsUncategorized(page, 1)).toBeVisible();
  await expect(list.rows).toHaveCount(1);
  await expect(transactionRow(page, 'Example Shop 6').root).toBeVisible();
  await expectNoHorizontalOverflow(page);
  await page.goBack();
  await expect(filterChip(page, 'Uncategorized')).toHaveCount(0);
  await expect(walk.root).toBeHidden();
  await expect(page).not.toHaveURL(/oneByOne/);
});

test('a link straight to Categorize closes to the uncategorized rows, leaving no entry Back would reopen', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  const list = transactionList(page);
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions');
  await expect(list.rows).toHaveCount(50);
  await page.goto('/transactions?uncategorized=true&oneByOne=true');
  const walk = categorizeWalk(page);
  await expect(walk.progress).toHaveText('1 of 3');

  await walk.close.click();
  await expect(walk.root).toBeHidden();
  await expect(page).not.toHaveURL(/oneByOne/);
  await expect(filterChip(page, 'Uncategorized')).toBeVisible();
  await expect(list.rows).toHaveCount(3);

  await page.goBack();
  await expect(page).not.toHaveURL(/uncategorized|oneByOne/);
  await expect(walk.root).toBeHidden();
  await expect(list.rows).toHaveCount(50);
});

test('on a phone, Categorize leaves a row it sent back for an AI re-check unsorted when Previous returns to it', async ({
  page,
  bankData,
}) => {
  const ids = idsOf(await bankData({accounts: [{transactions: sameMerchantHistory()}]}));
  await offerRecheck(page);
  const writes = recordSavedCategoryWrites(page);
  await storeTheme(page, 'light');
  const walk = await openWalkOnPhone(page);
  await expectTheme(page, 'light');
  await expect(walk.progress).toHaveText('1 of 3');
  await animationsSettled(walk.root);
  await expectOnCard(walk.root);
  const groceries = walk.categories.getByRole('button', {name: 'Groceries'});
  await walk.skip.click();
  await expect(walk.progress).toHaveText('2 of 3');
  await groceries.click();
  await walk
    .question('Let AI re-check the other Example Shop 2 payment?')
    .getByRole('button', {name: 'Re-check the other one'})
    .click();
  await expect(walk.progress).toHaveText('3 of 3');
  expect(writes).toEqual([{id: ids[4], category: 'GROCERIES', applyToTransactionIds: [ids[1]]}]);
  await walk.previous.click();
  await expect(walk.progress).toHaveText('2 of 3');
  await expect(groceries).toHaveAttribute('aria-current', 'true');
  await walk.previous.click();
  await expect(walk.progress).toHaveText('1 of 3');
  await expect(groceries).not.toHaveAttribute('aria-current', 'true');
});

test('in Categorize, a rate-limited category preview is toasted once with the wait, and the row stays', async ({
  page,
  bankData,
}) => {
  await bankData({accounts: [{transactions: history()}]});
  await rateLimited(page, /\/bank-transactions\/[\da-f-]{36}\/category-impact\?/);
  const walk = await openWalkOnPhone(page);
  await walk.categories.getByRole('button', {name: 'Groceries'}).click();

  await expect(toasts(page)).toContainText(
    "Couldn't preview the category changes. Nothing was saved. Try again.Too many requests. Try again in about 30 seconds.",
  );
  expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
  await expect(walk.progress).toHaveText('1 of 3');
});

test('on a phone, a failed save from the other-payments step is toasted once, and the step stays to try again', async ({
  page,
  bankData,
}) => {
  const ids = idsOf(await bankData({accounts: [{transactions: sameMerchantHistory()}]}));
  const writes = recordSavedCategoryWrites(page);
  await errorReply(page, /\/bank-transactions\/[\da-f-]{36}\/category$/, {...REFUSED, times: 1});
  const walk = await openWalkOnPhone(page);
  await walk.categories.getByRole('button', {name: 'Groceries'}).click();
  const question = walk.question('Move the other Example Shop 2 payment to Groceries too?');
  await question.getByRole('button', {name: 'Move both to Groceries'}).click();
  const failure = "Couldn't save the transaction category. Try again.";
  await expect(page.getByText(failure).first()).toBeVisible();
  expect(await countAfterToasts(page, page.getByText(failure))).toBe(1);
  await expect(question).toBeVisible();
  await expect(walk.progress).toHaveText('1 of 3');

  await question.getByRole('button', {name: 'Move both to Groceries'}).click();
  await expect(walk.progress).toHaveText('3 of 3');
  expect(writes).toEqual([{id: ids[1], category: 'GROCERIES', applyToTransactionIds: [ids[4]]}]);
});

function payee(index: number) {
  if (index < 99) return {description: 'Example Bulk', bookingDate: '2026-11-10'};
  if (index === 99) return {description: 'Example Single', bookingDate: '2026-11-09'};
  return {description: 'Example Later', bookingDate: '2026-11-08'};
}

test('Categorize goes on past the first hundred uncategorized rows until none is left', async ({
  page,
  bankData,
}) => {
  test.slow();
  await bankData({
    accounts: [
      {
        transactions: Array.from({length: 150}, (_, index) =>
          shopRow(index, payee(index).bookingDate, {
            category: 'NEEDS_REVIEW',
            description: payee(index).description,
          }),
        ),
      },
    ],
  });
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width: 390, height: 844});
  await page.goto('/transactions?uncategorized=true');
  await transactionList(page).categorize.click();
  const walk = categorizeWalk(page);
  await expect(walk.progress).toHaveText('1 of 150');

  await walk.root.getByRole('button', {name: 'Groceries'}).click();
  await walk.root.getByRole('button', {name: 'Move all 98 to Groceries'}).click();
  await expect(walk.progress).toHaveText('100 of 150');
  await expect(walk.card.getByRole('heading', {name: 'Example Single'})).toBeVisible();
  let uncategorizedLoads = 0;
  page.on('request', (request) => {
    if (uncategorized(request)) uncategorizedLoads++;
  });
  await rateLimited(page, /\/bank-transactions\?/, {
    body: {statusCode: 429, message: 'Synthetic rate limit'},
    when: uncategorized,
    times: 1,
  });
  await walk.skip.click();
  await expect(walk.root.getByText("Couldn't load the transactions to categorize")).toBeVisible();
  await expect(walk.root.getByRole('button', {name: 'Try again'})).toBeVisible();
  expect(uncategorizedLoads).toBe(1);
  await walk.root.getByRole('button', {name: 'Try again'}).click();

  await expect(walk.progress).toHaveText('101 of 150');
  await expect(walk.card.getByRole('heading', {name: 'Example Later'})).toBeVisible();
  await walk.root.getByRole('button', {name: 'Groceries'}).click();
  await walk.root.getByRole('button', {name: 'Move all 49 to Groceries'}).click();
  await expect(walk.done.getByRole('heading', {name: 'All done'})).toBeVisible();
  await expect(walk.root).toContainText('149 sorted · 1 skipped, still uncategorized');
});

const WORST_PAYEE = 'Aleksandra Wiśniewska-Kowalczyk Interior Design and Renovation Studio';
const WORST_DESCRIPTION =
  'SEPA OVERBOEKING IBAN: NL91ABNA0417164300 BIC: ABNANL2A NAAM: ALEKSANDRA WISNIEWSKA-KOWALCZYK INTERIOR DESIGN OMSCHRIJVING: FACTUUR 2026-000123456789/RENOVATIE';
const SUGGESTED: BankTransactionCategory[] = [
  'TAXES_AND_GOVERNMENT',
  'HOUSING_AND_UTILITIES',
  'GIFTS_AND_DONATIONS',
];

const worstCaseData = (): TestBankDataRequest => ({
  bankName: 'Coöperatieve Rabobank U.A. Zakelijk Betalingsverkeer Amsterdam Zuidoost',
  accounts: [
    {
      alias: 'Gezamenlijke rekening huishouden, vaste lasten en vakanties 2026',
      transactions: [
        {
          amount: '-12345678.90',
          bookingDate: '2026-11-10',
          description: WORST_DESCRIPTION,
          counterpartyName: WORST_PAYEE,
          note: 'Deposit for the renovation, to be settled against the final invoice in spring',
          category: 'NEEDS_REVIEW',
          categoryStatus: 'COMPLETED',
          categorySource: 'AI',
          categorySuggestions: SUGGESTED,
        },
        {
          amount: '-12345678.90',
          currency: 'CHF',
          instructedAmount: '-13234567.89',
          instructedCurrency: 'EUR',
          bookingDate: '2026-11-08',
          description: 'Jo',
          category: 'NEEDS_REVIEW',
          categoryStatus: 'COMPLETED',
          categorySource: 'AI',
          leftOutOfTotals: true,
        },
        ...Array.from({length: 5}, (_, other) => ({
          amount: '-12345678.90',
          bookingDate: '2026-10-01',
          description: WORST_DESCRIPTION,
          counterpartyName: WORST_PAYEE,
          category: other < 3 ? ('SHOPPING' as const) : ('TAXES_AND_GOVERNMENT' as const),
          categoryStatus: 'COMPLETED' as const,
          categorySource: 'AI' as const,
        })),
      ],
    },
    {
      name: 'Savings',
      transactions: [
        {
          amount: '98765432.10',
          bookingDate: '2026-11-09',
          description: '/TRTP/SEPA-TRANSFER/IBAN/NL91ABNA0417164300/REMI/INV-2026-000123456789',
          category: 'NEEDS_REVIEW',
          categoryStatus: 'COMPLETED',
          categorySource: 'AI',
          categorySuggestions: SUGGESTED,
        },
      ],
    },
    {
      name: 'Closed account',
      isActive: false,
      transactions: [
        {
          amount: '-1234567.89',
          currency: 'SEK',
          instructedAmount: '-108642.17',
          instructedCurrency: 'EUR',
          bookingDate: '2026-11-09',
          description: 'Café 🍕 東京ラーメン',
          category: 'HOUSING_AND_UTILITIES',
          categoryStatus: 'SKIPPED',
          categorySource: null,
        },
      ],
    },
  ],
});

const linesOf = (text: Locator) =>
  text.evaluate(
    (element) => new Set(Array.from(element.getClientRects(), (line) => line.bottom)).size,
  );

for (const viewport of [
  {width: 320, height: 568},
  {width: 1440, height: 900},
]) {
  test(`Categorize keeps a worst-case transaction, its suggestions and its other payments in reach at ${viewport.width}px, at 150% text too`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    await bankData(worstCaseData());
    await page.clock.setFixedTime(TODAY);
    await page.setViewportSize(viewport);
    await page.goto('/transactions?uncategorized=true&oneByOne=true');
    const walk = categorizeWalk(page);
    await expect(walk.progress).toHaveText('1 of 3');
    await expect(walk.card.getByRole('heading', {name: WORST_PAYEE})).toBeVisible();
    await animationsSettled(walk.root);
    const within = async (inner: Locator, outer: Locator) => {
      const [box, bounds] = await Promise.all([boxOf(inner), boxOf(outer)]);
      expect(box.x).toBeGreaterThanOrEqual(bounds.x - 0.5);
      expect(box.x + box.width).toBeLessThanOrEqual(bounds.x + bounds.width + 0.5);
      expect(box.y + box.height).toBeLessThanOrEqual(bounds.y + bounds.height + 0.5);
    };
    const runsPast = () =>
      walk.root.evaluate((root) => {
        const bounds = root.getBoundingClientRect();
        return Array.from(root.querySelectorAll<HTMLElement>('*'))
          .filter(
            (element) =>
              element.offsetParent !== null && !element.closest('.sr-only, [role=progressbar]'),
          )
          .filter((element) => {
            const box = element.getBoundingClientRect();
            return box.left < bounds.left - 1 || box.right > bounds.right + 1;
          })
          .map((element) => element.textContent.slice(0, 40));
      });
    const walking = async () => {
      expect(await runsPast()).toEqual([]);
      const title = walk.card.getByRole('heading');
      const amount = walk.card.locator('.numeric').first();
      expect(await linesOf(amount), 'The amount on one line').toBe(1);
      await within(walk.card, walk.root);
      await within(amount, walk.card);
      const [titleBox, amountBox] = await Promise.all([boxOf(title), boxOf(amount)]);
      expect(titleBox.x + titleBox.width).toBeLessThanOrEqual(amountBox.x);
      await expect(walk.suggested.getByRole('button')).toHaveText([
        'Taxes and government',
        'Housing and utilities',
        'Gifts and donations',
      ]);
      await within(walk.previous, walk.root);
      await within(walk.skip, walk.root);
    };
    await walking();
    expect(await brokenAmounts(walk.root)).toEqual([]);
    await atLargeText(page, walking);

    await walk.suggested.getByRole('button', {name: 'Gifts and donations'}).click();
    const others = walk.question(`Move other ${WORST_PAYEE} payments to Gifts and donations too?`);
    await expect(others.getByRole('heading', {level: 2})).toBeVisible();
    const asking = async () => {
      expect(await runsPast()).toEqual([]);
      expect(await brokenAmounts(others)).toEqual([]);
      expect(await linesOf(walk.card.locator('.numeric').first())).toBe(1);
      for (const action of await others.locator('footer').getByRole('button').all())
        await within(action, walk.root);
    };
    await asking();
    await atLargeText(page, asking);
  });
}
