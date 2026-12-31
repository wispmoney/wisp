import type {Page} from '@playwright/test';
import {
  BANK_ACCOUNT_JOIN_UNDO_ERROR_MESSAGES,
  type BankAccountJoinRequest,
  type TestBankDataRequest,
  type TestBankDataResponse,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, accountsPage, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {
  errorReply,
  holdRequests,
  loseReplies,
  mockBankRefresh,
  rateLimited,
  transformBankConnections,
  transformSavedAccount,
} from '../../utils/api-mocks';
import {reopenTab} from '../../utils/bank-refresh';
import {requestsAnswered, runClock, skipClock} from '../../utils/clock';
import {
  BANK,
  JOIN_URL,
  UNDO_URL,
  importedAtBank,
  joinDialog,
  joinedCard,
  reviewAndJoin,
  rows,
  sameAccountTwice,
  undoElsewhere,
  undoPart,
  undoWithFailedRefresh,
} from '../../utils/join-accounts';

test.use({serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await mockBankRefresh(page);
});

for (const {undone, undoIn} of [
  {undone: 'here', undoIn: undoWithFailedRefresh},
  {
    undone: 'in another tab',
    undoIn: async (page: Page, {syncedAccountId}: {syncedAccountId: string}) => {
      await undoElsewhere(page, syncedAccountId);
      await reopenTab(page);
    },
  },
])
  test(`the details of an imported account move on to the account it was joined into, stay there after Undo ${undone}, Back closes them, and the separate account that is deleted later has none`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const {importedAccountId, syncedAccountId} = await sameAccountTwice(page, bankData);
    await page.goto('/accounts');
    const {accounts, offer} = undoPart(page);
    await accounts.account('Example Current').click();
    await expect(accounts.hideSwitch).toBeVisible();
    await reviewAndJoin(page);
    await expect(offer).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`accountId=${syncedAccountId}`));
    await undoIn(page, {importedAccountId, syncedAccountId});
    await expect(offer).toHaveCount(0);
    await expect(accounts.account('Example Current')).toBeVisible();
    await expect(accounts.panel).toContainText('Example Checking');
    await page.goBack();
    await expect(accounts.panel).toHaveCount(0);
    await expect(page).toHaveURL(/\/accounts$/);

    await accounts.account('Example Current').click();
    await expect(accounts.hideSwitch).toBeVisible();
    await transformBankConnections(page, (connections) =>
      connections.map((connection) => ({
        ...connection,
        bankAccounts: connection.bankAccounts.filter(({id}) => id !== importedAccountId),
      })),
    );
    await reopenTab(page);
    await expect(accounts.account('Example Current')).toHaveCount(0);
    await expect(accounts.panel).toContainText("Couldn't find this account");
    await expect(page).toHaveURL(new RegExp(`accountId=${importedAccountId}`));
  });

test('the details of an imported account close when the account it was joined into is gone too', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const {importedAccountId, syncedAccountId} = await sameAccountTwice(page, bankData);
  await page.goto(`/accounts?accountId=${importedAccountId}`);
  const {accounts} = undoPart(page);
  await expect(accounts.hideSwitch).toBeVisible();
  await accounts.bank(BANK).getByRole('button', {name: 'Review'}).click();
  const {dialog} = joinDialog(page);
  await expect(dialog.getByRole('button', {name: 'Join into Example Checking'})).toBeEnabled();
  await transformBankConnections(page, (connections) =>
    connections.map((connection) => ({
      ...connection,
      bankAccounts: connection.bankAccounts.filter(({id}) => id !== syncedAccountId),
    })),
  );
  await dialog.getByRole('button', {name: 'Join into Example Checking'}).click();
  await expect(dialog).toBeHidden();
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(accounts.panel).toHaveCount(0);
});

for (const width of [1440, 390])
  test(`the details of an imported account follow a join made in another tab, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    const pair = await sameAccountTwice(page, bankData);
    await page.goto(`/accounts?accountId=${pair.importedAccountId}`);
    const {accounts, offer} = undoPart(page);
    await expect(accounts.hideSwitch).toBeVisible();
    const joined = await page.request.post(JOIN_URL, {
      data: {join: [pair], keepApart: []} satisfies BankAccountJoinRequest,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(joined.ok()).toBe(true);
    await reopenTab(page);
    await expect(offer).toBeVisible();
    await expect(page).toHaveURL(new RegExp(`accountId=${pair.syncedAccountId}`));
  });

for (const width of [1440, 390])
  test(`a join is undone from the joined account's details after a failed try, brings the imported account back and keeps the two apart, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    const {accounts, offer, undo} = await joinedCard(page, bankData);
    await expectAccessible(page);
    await errorReply(page, UNDO_URL, {
      times: 1,
      body: {statusCode: 500, message: 'Internal server error'},
    });
    await undo.click();
    const said = accounts.panel.getByRole('alert').filter({hasText: /./});
    const again = accounts.panel.getByRole('button', {name: 'Try again'});
    await expect(said).toHaveText("Couldn't undo. Try again.");
    await errorReply(page, UNDO_URL, {
      times: 1,
      body: {statusCode: 409, message: 'This bank is syncing right now.', code: 'sync_running'},
    });
    await again.click();
    await expect(said).toHaveText('Bank sync is in progress. Try again in a moment.');
    await again.click();
    await expect(offer).toHaveCount(0);
    await expect(page.getByText('The accounts are separate again', {exact: true})).toHaveCount(1);
    await accounts.closePanel.click();
    await expect(accounts.account('Example Current')).toBeVisible();
    await expect(accounts.account('Example Checking')).toBeVisible();
    await expect(accounts.bank(BANK).getByRole('button', {name: 'Review'})).toHaveCount(0);
  });

for (const {code, why, status} of [
  ...Object.entries(BANK_ACCOUNT_JOIN_UNDO_ERROR_MESSAGES).map(([code, why]) => ({
    code,
    why,
    status: 410,
  })),
  {code: 'join_not_found', why: "This join can't be undone any more.", status: 404},
])
  test(`a join that can't be undone (${code}) says why and is no longer offered`, async ({
    page,
    bankData,
  }) => {
    const {accounts, offer, undo} = await joinedCard(page, bankData);
    await errorReply(page, UNDO_URL, {status, body: {statusCode: status, message: why, code}});
    await undo.click();
    await expect(accounts.panel.getByRole('alert').filter({hasText: /./})).toHaveText(why);
    await expect(offer).toHaveCount(0);
    await expect(undo).toHaveCount(0);
  });

test('undoing is sent again when its answer is lost, and is switched off while offline', async ({
  page,
  context,
  bankData,
}) => {
  const {accounts, offer, undo} = await joinedCard(page, bankData);
  await context.setOffline(true);
  await expect(accounts.panel.getByRole('button', {name: /Connect to undo/})).toBeDisabled();
  await context.setOffline(false);
  const lost = await loseReplies(page, UNDO_URL, {times: 1});
  await undo.click();
  await expect(page.getByText('The accounts are separate again', {exact: true})).toHaveCount(1);
  expect(lost).toHaveLength(1);
  await expect(offer).toHaveCount(0);
});

test('a join that is undone is not offered again while the accounts can’t be read', async ({
  page,
  bankData,
}) => {
  const {accounts, offer, undo} = await joinedCard(page, bankData);
  await rateLimited(page, `${API_URL}/bank-connections`, {method: 'GET'});
  await undo.click();
  await expect(page.getByText('The accounts are separate again', {exact: true})).toHaveCount(1);
  await expect(offer).toHaveCount(0);
  await accounts.closePanel.click();
  await expect(accounts.panel).toHaveCount(0);
  await accounts.account('Example Checking').click();
  await expect(accounts.hideSwitch).toBeVisible();
  await expect(offer).toHaveCount(0);
});

async function twoJoinedIntoOne(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  await bankData({bankName: BANK, accounts: [{name: 'Example Checking'}]});
  await importedAtBank(page, bankData, [
    {name: 'Example Current', transactions: rows(3, '2025-01-03', '2025-02-28')},
    {name: 'Example Pot', transactions: rows(2, '2025-03-02', '2025-04-30')},
  ]);
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  await accounts.bank(BANK).getByRole('button', {name: 'Review'}).click();
  const {dialog, entries} = joinDialog(page);
  for (const entry of await entries.all()) await entry.getByRole('checkbox').click();
  await dialog.getByRole('button', {name: 'Join 2 accounts'}).click();
  await expect(dialog).toBeHidden();
  await accounts.account('Example Checking').click();
  return {accounts, undo: accounts.panel.getByRole('button', {name: 'Undo join'})};
}

test('two imports joined into one account are undone one after the other, the newest first', async ({
  page,
  bankData,
}) => {
  const {accounts, undo} = await twoJoinedIntoOne(page, bankData);
  await undo.click();
  await expect(accounts.account('Example Pot')).toBeVisible();
  await expect(accounts.account('Example Current')).toHaveCount(0);
  await undo.click();
  await expect(accounts.account('Example Current')).toBeVisible();
  await expect(undo).toHaveCount(0);
});

test('an undo whose answers all got lost is told as done, and the earlier join is offered as its own', async ({
  page,
  bankData,
}) => {
  const {accounts, undo} = await twoJoinedIntoOne(page, bankData);
  const lost = await loseReplies(page, UNDO_URL);
  await undo.click();
  await expect(page.getByText('The accounts are separate again', {exact: true})).toHaveCount(1);
  expect(lost).toHaveLength(2);
  await expect(accounts.account('Example Pot')).toBeVisible();
  await expect(accounts.account('Example Current')).toHaveCount(0);
  await expect(undo).toBeEnabled();
  await expect(accounts.panel.getByRole('alert').filter({hasText: /./})).toHaveCount(0);
});

const withoutUndo = (page: Page) =>
  transformBankConnections(page, (connections) =>
    connections.map((connection) => ({
      ...connection,
      bankAccounts: connection.bankAccounts.map((account) => ({...account, joinUndo: null})),
    })),
  );

test('a join is offered for undoing until Wisp says its hour is over, also on a device whose clock is wrong', async ({
  page,
  bankData,
}) => {
  const lateTomorrow = new Date();
  lateTomorrow.setDate(lateTomorrow.getDate() + 1);
  lateTomorrow.setHours(22, 30, 0, 0);
  await page.clock.install({time: lateTomorrow});
  const {accounts, offer} = await joinedCard(page, bankData);
  await expect(offer).toContainText(/until 23:\d{2}\.$/);
  await skipClock(page, '01:01:00');
  await expect(offer).toContainText(/until \d{1,2}\s[A-Z][a-z]{2},\s00:\d{2}\.$/);
  await withoutUndo(page);
  await skipClock(page, '01:01:00');
  await expect(offer).toHaveCount(0);
  await expect(accounts.hideSwitch).toBeVisible();
});

test('a join is offered no longer than Wisp still allows, on a device whose clock is behind', async ({
  page,
  bankData,
}) => {
  const left = 5.5 * 60_000;
  await transformBankConnections(page, (connections) =>
    connections.map((connection) => ({
      ...connection,
      bankAccounts: connection.bankAccounts.map((account) => ({
        ...account,
        joinUndo: account.joinUndo && {
          ...account.joinUndo,
          undoableUntil: new Date(Date.now() + left).toISOString(),
          undoableForMs: left,
        },
      })),
    })),
  );
  await page.clock.install({time: Date.now() - 2 * 3_600_000});
  const {accounts, offer} = await joinedCard(page, bankData);
  await requestsAnswered(page);
  const release = await holdRequests(page, `${API_URL}/bank-connections`, {method: 'GET'});
  try {
    await runClock(page, left + 1_000);
    await expect(offer).toHaveCount(0);
    await expect(accounts.hideSwitch).toBeVisible();
  } finally {
    release();
  }
});

test('hiding the joined account leaves the time to undo as Wisp answers it, while the list can’t be read again', async ({
  page,
  bankData,
}) => {
  await page.clock.install();
  const {accounts, offer} = await joinedCard(page, bankData);
  await skipClock(page, '40:00');
  await transformSavedAccount(page, (account) => ({
    ...account,
    joinUndo: account.joinUndo && {...account.joinUndo, undoableForMs: 20 * 60_000},
  }));
  await rateLimited(page, `${API_URL}/bank-connections`, {method: 'GET'});
  await accounts.hideSwitch.click();
  await expect(accounts.hideSwitch).toBeChecked();
  await expect(offer).toBeVisible();
  await skipClock(page, '19:00');
  await expect(offer).toBeVisible();
  await skipClock(page, '01:01');
  await expect(offer).toHaveCount(0);
});

test("details opened after a join's hour never offer to undo it", async ({page, bankData}) => {
  await page.clock.install();
  const {accounts, offer} = await joinedCard(page, bankData);
  await accounts.closePanel.click();
  await expect(accounts.panel).toHaveCount(0);
  await skipClock(page, '01:01:00');
  const release = await holdRequests(page, `${API_URL}/bank-connections`, {method: 'GET'});
  try {
    await accounts.account('Example Checking').click();
    await expect(accounts.hideSwitch).toBeVisible();
    await expect(offer).toHaveCount(0);
  } finally {
    release();
  }
});
