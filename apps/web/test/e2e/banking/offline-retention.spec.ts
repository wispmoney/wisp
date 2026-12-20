import type {Page} from '@playwright/test';
import type {
  BankTransactionsResponse,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {
  API_URL,
  accountsPage,
  expect,
  sidebar,
  test,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {fulfillJson, worstCaseReply} from '../../utils/api-mocks';

const CACHE_KEY = 'wisp-offline-cache';
const PADDING = {padding: 'x'.repeat(700_000)};
type SavedCache = {timestamp: number; clientState: {queries: {queryKey: unknown[]}[]}};

const savedSearches = (page: Page) =>
  page.evaluate((key) => {
    const cache = JSON.parse(localStorage.getItem(key) ?? 'null') as SavedCache | null;
    return cache?.clientState.queries
      .filter((query) => query.queryKey[0] === 'bank-transactions')
      .map((query) => (query.queryKey[2] as {search?: string}).search ?? '')
      .sort();
  }, CACHE_KEY);
const hasSavedAccount = (page: Page) =>
  page.evaluate(
    (key) =>
      (
        JSON.parse(localStorage.getItem(key) ?? 'null') as SavedCache | null
      )?.clientState.queries.some((query) => query.queryKey[0] === 'currentAccount') ?? false,
    CACHE_KEY,
  );
const savedAt = (page: Page) =>
  page.evaluate(
    (key) => (JSON.parse(localStorage.getItem(key) ?? 'null') as SavedCache | null)?.timestamp,
    CACHE_KEY,
  );
const isTransactionsRequest = (url: URL) => url.href.startsWith(`${API_URL}/bank-transactions?`);
const saveFailedToast = (page: Page) => page.getByText("Wisp can't save data for offline use");

async function padTransactionPages(page: Page) {
  await worstCaseReply(page, isTransactionsRequest, async (route) => {
    const response = await route.fetch();
    const body = (await response.json()) as BankTransactionsResponse;
    await fulfillJson<BankTransactionsResponse>(route, {...body, ...PADDING}, response);
  });
}

async function search(page: Page, text: string, row: string) {
  await transactionList(page).search.fill(text);
  await expect(page).toHaveURL(new RegExp(`search=${text}`));
  await expect(transactionRow(page, row).root.first()).toBeVisible();
}

async function createRows(bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>) {
  await bankData({
    accounts: [
      {
        transactions: [
          {amount: '-4.50', bookingDate: '2026-08-26', description: 'Coffee shop'},
          {amount: '100.00', bookingDate: '2026-08-20', description: 'Salary'},
          {amount: '-12.50', bookingDate: '2026-08-18', description: 'Provider purchase'},
          ...Array.from({length: 9}, (_, index) => ({
            amount: '-1.00',
            bookingDate: `2026-08-${String(17 - index).padStart(2, '0')}`,
            description: `Extra transaction ${index + 1}`,
          })),
        ],
      },
    ],
  });
}

test.describe('offline retention', () => {
  test('keeps the views on screen and the newest others within the budget', async ({
    page,
    context,
    bankData,
  }) => {
    test.setTimeout(40000);
    await createRows(bankData);
    await padTransactionPages(page);
    await page.goto('/transactions');
    await expect(transactionRow(page, 'Coffee shop').root).toBeVisible();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await search(page, 'Coffee', 'Coffee shop');
    await search(page, 'Salary', 'Salary');
    await search(page, 'Provider', 'Provider purchase');
    await search(page, 'Extra', 'Extra transaction 1');

    await expect.poll(() => savedSearches(page)).toEqual(['Extra', 'Provider', 'Salary']);
    expect(await hasSavedAccount(page)).toBe(true);

    await context.setOffline(true);
    for (const [text, row] of [
      ['Salary', 'Salary'],
      ['Salary', 'Salary'],
      ['Extra', 'Extra transaction 1'],
    ]) {
      const previousSave = await savedAt(page);
      await page.goto(`/transactions?search=${text}`);
      await expect(transactionRow(page, row).root.first()).toBeVisible();
      await expect.poll(() => savedAt(page)).not.toBe(previousSave);
    }
    expect(await savedSearches(page)).toEqual(['Extra', 'Provider', 'Salary']);
    await page.goto('/transactions?search=Coffee');
    await expect(page.getByRole('heading', {name: "You're offline"})).toBeVisible();
    await expect(page.getByText('This loads once the device is back online.')).toBeVisible();
    await expect(transactionRow(page, 'Coffee shop').root).toBeHidden();
    await page.getByRole('button', {name: 'Try again'}).click();
    await expect(page.getByRole('button', {name: 'Trying again…'})).toBeDisabled();

    await context.setOffline(false);
    await expect(transactionRow(page, 'Coffee shop').root).toBeVisible({timeout: 15000});
    await expect(page.getByRole('status').filter({hasText: /^Offline/})).toBeHidden({
      timeout: 15000,
    });

    await expect.poll(() => savedSearches(page)).toEqual(['Coffee', 'Extra', 'Provider']);
    await sidebar(page).link('Accounts').click();
    await expect(accountsPage(page).accounts.first()).toBeVisible();
    await expect.poll(() => savedSearches(page)).toEqual(['Coffee', 'Extra']);
  });

  test('a full browser storage drops older views but keeps the account signed in', async ({
    page,
    context,
    bankData,
  }) => {
    test.setTimeout(30000);
    await createRows(bankData);
    await page.addInitScript((key) => {
      const setItem = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem')!.value as (
        this: Storage,
        name: string,
        value: string,
      ) => void;
      Storage.prototype.setItem = function (name: string, value: string) {
        if (name === key && (value.length > 1_600_000 || 'wispStorageFull' in window))
          throw new DOMException('Full', 'QuotaExceededError');
        setItem.call(this, name, value);
      };
    }, CACHE_KEY);
    await padTransactionPages(page);
    await page.goto('/transactions');
    await expect(transactionRow(page, 'Coffee shop').root).toBeVisible();
    await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
    await search(page, 'Coffee', 'Coffee shop');
    await search(page, 'Salary', 'Salary');
    await expect.poll(() => savedSearches(page)).toEqual(['Coffee', 'Salary']);
    expect(await hasSavedAccount(page)).toBe(true);
    await expect(saveFailedToast(page)).toBeHidden();

    await page.evaluate(() => Object.assign(window, {wispStorageFull: true}));
    await search(page, 'Provider', 'Provider purchase');
    await expect(saveFailedToast(page)).toBeVisible();
    expect(await savedSearches(page)).toEqual(['Coffee', 'Salary']);
    await expect(sidebar(page).navigation).toBeVisible();
    await expect(page).toHaveURL(/\/transactions/);

    await page.evaluate(() => Reflect.deleteProperty(window, 'wispStorageFull'));
    await search(page, 'Extra', 'Extra transaction 1');
    await expect(saveFailedToast(page)).toBeHidden();
    await expect.poll(() => savedSearches(page)).toEqual(['Extra', 'Provider']);

    await context.setOffline(true);
    await page.reload();
    await expect(transactionRow(page, 'Extra transaction 1').root).toBeVisible();
    await context.setOffline(false);
    await expect(page.getByRole('status').filter({hasText: /^Offline/})).toBeHidden({
      timeout: 15000,
    });

    await page.evaluate(() => Object.assign(window, {wispStorageFull: true}));
    await search(page, 'Coffee', 'Coffee shop');
    await expect(saveFailedToast(page)).toBeVisible();
    const other = await context.newPage();
    await other.goto('/login');
    await other.evaluate(() => localStorage.setItem('wisp-logout-signal', crypto.randomUUID()));
    await expect(page).toHaveURL(/\/login$/);
    await expect(saveFailedToast(page)).toBeHidden();
  });
});
