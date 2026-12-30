import type {Page} from '@playwright/test';
import {
  type BankConnection,
  type TestBankAccountInput,
  type TestBankDataRequest,
  type TestBankDataResponse,
  type TestBankTransactionInput,
  type UpdateBankAccountRequest,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, accountsPage, expect} from '../fixtures';
import {errorReply} from './api-mocks';
import {reopenTab} from './bank-refresh';
import {requestsAnswered} from './clock';
import {EXAMPLE_IBAN} from './statement-files';

export const BANK = 'Example Bank';
export const QUESTION = 'Join accounts you already import?';

export const rows = (count: number, from: string, through: string): TestBankTransactionInput[] =>
  [from, ...Array<string>(Math.max(count - 2, 0)).fill('2025-05-01'), through]
    .slice(0, count)
    .map((bookingDate) => ({amount: '-5.00', bookingDate}));

export async function importedAtBank(
  page: Page,
  bankData: (request: {statementFiles: true; accounts: TestBankAccountInput[]}) => Promise<{
    connectionId: string;
    bankAccounts: {id: string}[];
  }>,
  accounts: TestBankAccountInput[],
  bankName = BANK,
) {
  const files = await bankData({statementFiles: true, accounts});
  for (const {id} of files.bankAccounts) {
    const named = await page.request.patch(
      `${API_URL}/bank-connections/${files.connectionId}/accounts/${id}`,
      {data: {bankName} satisfies UpdateBankAccountRequest, headers: APP_ORIGIN_HEADERS},
    );
    expect(named.ok()).toBe(true);
  }
  return files.bankAccounts.map(({id}) => id);
}

export const JOIN_URL = `${API_URL}/bank-connections/join`;

const questionOf = (page: Page) =>
  page.getByRole('dialog', {name: QUESTION}).or(page.getByRole('complementary', {name: QUESTION}));

export const joinDialog = (page: Page) => {
  const dialog = questionOf(page);
  const into = dialog.getByRole('radiogroup', {name: 'Join Example Pot into'});
  return {
    dialog,
    entries: dialog.getByRole('list').locator(':scope > li'),
    into,
    option: (text: string) => into.getByRole('radio').filter({hasText: text}),
  };
};

export async function sameAccountTwice(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  const synced = await bankData({
    bankName: BANK,
    accounts: [{name: 'Example Checking', iban: EXAMPLE_IBAN}],
  });
  const [importedAccountId] = await importedAtBank(page, bankData, [
    {
      name: 'Example Current',
      iban: EXAMPLE_IBAN,
      transactions: rows(3, '2025-01-03', '2025-10-31'),
    },
  ]);
  return {importedAccountId, syncedAccountId: synced.bankAccounts[0].id};
}

export async function reviewAndJoin(page: Page) {
  await accountsPage(page).bank(BANK).getByRole('button', {name: 'Review'}).click();
  const {dialog} = joinDialog(page);
  await dialog.getByRole('button', {name: 'Join 1 account'}).click();
  await expect(dialog).toBeHidden();
}

export function undoPart(page: Page) {
  const accounts = accountsPage(page);
  const offer = accounts.panel.getByText(
    /^Joined with an account you imported\. You can undo this until (\d{1,2}\s[A-Z][a-z]{2},\s)?\d{2}:\d{2}\.$/,
  );
  return {accounts, offer, undo: accounts.panel.getByRole('button', {name: 'Undo join'})};
}

export async function joinedCard(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  await sameAccountTwice(page, bankData);
  await page.goto('/accounts');
  await reviewAndJoin(page);
  const part = undoPart(page);
  await expect(part.accounts.account('Example Current')).toHaveCount(0);
  await part.accounts.account('Example Checking').click();
  await expect(part.offer).toBeVisible();
  return part;
}

export const UNDO_URL = `${API_URL}/bank-connections/join/undo/*`;

export async function undoElsewhere(page: Page, syncedAccountId: string) {
  const read = await page.request.get(`${API_URL}/bank-connections`);
  const connections = (await read.json()) as BankConnection[];
  const joined = connections
    .flatMap(({bankAccounts}) => bankAccounts)
    .find(({id}) => id === syncedAccountId)!;
  const undone = await page.request.post(UNDO_URL.replace('*', joined.joinUndo!.undoId), {
    headers: APP_ORIGIN_HEADERS,
  });
  expect(undone.ok()).toBe(true);
}

export async function undoWithFailedRefresh(
  page: Page,
  {importedAccountId}: {importedAccountId: string},
) {
  const {accounts, offer, undo} = undoPart(page);
  const list = `${API_URL}/bank-connections`;
  await errorReply(page, list);
  await undo.click();
  await expect(offer).toHaveCount(0);
  const address = `/accounts?accountId=${importedAccountId}`;
  await page.evaluate((url) => window.history.pushState({}, '', url), address);
  await expect(accounts.panel).toContainText("Couldn't find this account");
  await expect(page).toHaveURL(address);
  await page.goBack();
  await requestsAnswered(page);
  await page.unroute(list);
  await reopenTab(page);
}
