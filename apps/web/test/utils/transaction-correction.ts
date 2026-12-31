import type {Locator, Page} from '@playwright/test';
import type {
  BankTransaction,
  TestBankDataRequest,
  TestBankDataResponse,
  TestBankTransactionInput,
} from '@wisp/contracts';

import {API_URL, expect, rowParts, transactionDetails, transactionList} from '../fixtures';
import {loseConnection, loseReplies} from './api-mocks';
import {nextFrames} from './bank-refresh';
import {animationsSettled, boxOf, scrollPlace} from './layout';
import {recordSavedCategoryWrites} from './transaction-category';
import {chooseCategory} from './transaction-details';

export type Details = ReturnType<typeof transactionDetails>;
export type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

export const NOW = new Date('2026-12-10T12:00:00.000Z');
export const BAKERY = 'Example Bakery';

export const payment = (
  bookingDate: string,
  amount: string,
  overrides: Partial<TestBankTransactionInput> = {},
): TestBankTransactionInput => ({
  amount,
  bookingDate,
  description: BAKERY,
  counterpartyName: BAKERY,
  category: null,
  categoryStatus: 'FAILED',
  ...overrides,
});

export async function bakery(
  page: Page,
  bankData: BankData,
  second: Partial<TestBankTransactionInput>,
) {
  const {bankAccounts} = await bankData({
    accounts: [
      {
        transactionsFetchedThrough: '2026-12-10',
        transactions: [
          payment('2026-12-02', '-12.40'),
          payment('2026-12-05', '-8.10', second),
          payment('2026-12-08', '-6.30'),
          payment('2026-12-09', '-48.00', {
            description: 'Example Hardware',
            counterpartyName: 'Example Hardware',
          }),
        ],
      },
    ],
  });
  await page.clock.setFixedTime(NOW);
  return bankAccounts[0].transactionIds;
}

export const row = (page: Page, amount: string) =>
  rowParts(transactionList(page).rows.filter({hasText: amount}));

export async function openFirst(
  page: Page,
  bankData: BankData,
  second: Partial<TestBankTransactionInput> = {},
) {
  const ids = await bakery(page, bankData, second);
  const writes = recordSavedCategoryWrites(page);
  await page.goto('/transactions');
  await row(page, '-€12.40').open.click();
  const details = transactionDetails(page);
  await expect(details.amount).toHaveText('-€12.40');
  await animationsSettled(details.root);
  return {ids, writes, details};
}

export async function reviewWithSecondTicked(
  page: Page,
  bankData: BankData,
  second: Partial<TestBankTransactionInput> = {},
) {
  const opened = await openFirst(page, bankData, second);
  await chooseCategory(page, 'Groceries');
  await opened.details.similar.getByRole('checkbox', {name: /-€8\.10/}).click();
  return opened;
}

export async function stored(page: Page, ids: string[]) {
  return Promise.all(
    ids.map(async (id) => {
      const response = await page.request.get(`${API_URL}/bank-transactions/${id}`);
      const {category, categorySource} = (await response.json()) as BankTransaction;
      return {category, source: categorySource};
    }),
  );
}

export async function readListAgain(page: Page) {
  const read = page.waitForResponse(/\/bank-transactions\?/);
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange', {bubbles: true})));
  await read;
  await nextFrames(page);
}

export const MANUAL = {category: 'GROCERIES', source: 'MANUAL'};
export const FOLLOWED = {category: 'GROCERIES', source: 'HISTORY'};
export const UNCATEGORIZED = {category: null, source: null};
export const REFUSED = {status: 422, body: {statusCode: 422, message: 'Unprocessable Entity'}};
export const UNDO_URL = '**/bank-transactions/undo/*';
export const LIST_URL = /\/bank-transactions\?/;
export const BREAKDOWN_URL = '**/bank-transactions/breakdown?*';
export const correctionUrl = (id: string) => `**/bank-transactions/${id}/category`;
export const impactUrl = (id: string) => `**/bank-transactions/${id}/category-impact?*`;

export const places = ({undo, close, amount, category, tags}: Details, first: Locator = undo) =>
  Promise.all([first, close, amount, category, tags].map(boxOf));

export async function messageFit({message, title}: Details) {
  const [text, name] = [await boxOf(message), await boxOf(title.locator('span'))];
  const {sideways} = await scrollPlace(message);
  return {sideways, coversName: text.y + text.height - name.y >= 1};
}

export async function dropConnectionAfter(page: Page, url: string) {
  let returned = false;
  const lost = await loseReplies(page, url, {times: 1});
  await loseConnection(page, '**/health', {when: () => lost.length > 0 && !returned});
  return {
    lost,
    reconnect: () => {
      returned = true;
      return page.evaluate(() => window.dispatchEvent(new Event('focus')));
    },
  };
}
