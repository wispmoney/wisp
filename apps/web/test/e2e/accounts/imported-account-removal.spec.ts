import type {Page} from '@playwright/test';
import type {
  BankConnection,
  BankImportList,
  ErrorResponse,
  UpdateBankAccountRequest,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, accountsPage, expect, test} from '../../fixtures';
import {
  TOO_MANY_REQUESTS,
  errorReply,
  fulfillJson,
  holdRequests,
  mockBankRefresh,
} from '../../utils/api-mocks';
import {nextFrames, reopenTab, watchConnections} from '../../utils/bank-refresh';
import {animationsSettled, boxOf, layoutShifts} from '../../utils/layout';
import {sent} from '../../utils/sent-requests';
import {
  EXAMPLE_IBAN,
  OTHER_IBAN,
  camt053,
  daysAgo,
  importStatements,
  statementFile,
} from '../../utils/statement-files';

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await mockBankRefresh(page);
});

async function importedCard(page: Page) {
  const entry = (day: number) => ({
    amount: '-12.50',
    day: daysAgo(day),
    info: `Example Shop ${day}`,
  });
  await importStatements(page.request, [
    statementFile(
      'shared.xml',
      camt053(
        {iban: EXAMPLE_IBAN, entries: [entry(30), entry(29)]},
        {iban: OTHER_IBAN, entries: [entry(28)]},
      ),
    ),
  ]);
  await importStatements(page.request, [
    statementFile('own.xml', camt053({iban: EXAMPLE_IBAN, entries: [entry(10)]})),
  ]);
  return nameCard(page, 'Example Card');
}

const nameCard = (page: Page, alias: string) => patchCard(page, {alias});

async function patchCard(page: Page, change: UpdateBankAccountRequest) {
  const connections = (await (
    await page.request.get(`${API_URL}/bank-connections`)
  ).json()) as BankConnection[];
  const files = connections.find(({provider}) => provider === 'file')!;
  const cardId = files.bankAccounts.find(({name}) => name === 'NL91 ABNA 0417 1643 00')!.id;
  const changed = await page.request.patch(
    `${API_URL}/bank-connections/${files.id}/accounts/${cardId}`,
    {data: change, headers: APP_ORIGIN_HEADERS},
  );
  expect(changed.ok()).toBe(true);
  return cardId;
}

async function askToDelete(page: Page) {
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  await expect(accounts.accounts).toHaveCount(2);
  await accounts.account('Example Card').click();
  await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
  return {accounts, dialog: page.getByRole('alertdialog', {name: 'Delete Example Card?'})};
}

const accountRemovals = (page: Page) =>
  sent(page, 'DELETE', /^\/bank-connections\/[^/]+\/accounts\/[^/]+$/);

test('the question before deleting an imported account names what goes, by the name it has now, and hides it instead unless it is hidden already', async ({
  page,
  freshAccount: _account,
}) => {
  const removals = accountRemovals(page);
  await importedCard(page);
  const {accounts, dialog} = await askToDelete(page);
  await expect(dialog.getByRole('term')).toHaveText(['The account', 'Transactions', 'Imports']);
  await expect(dialog.getByRole('definition')).toHaveText(['Example Card', '3', '1']);
  const effect = await boxOf(dialog.getByText("This can't be undone."));
  const facts = await boxOf(dialog.getByRole('term').first());
  expect(effect.y + effect.height).toBeLessThanOrEqual(facts.y);
  await errorReply(page, `${API_URL}/bank-connections/*/accounts/*`, {method: 'PATCH', times: 1});
  await dialog.getByRole('button', {name: 'Hide it instead'}).click();
  await expect(dialog.getByRole('alert')).toHaveText("Couldn't hide Example Card. Try again.");
  await dialog.getByRole('button', {name: 'Try again'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(accounts.hideSwitch).toBeChecked();
  await nameCard(page, 'Example Travel Card');
  await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
  const renamed = page.getByRole('alertdialog', {name: 'Delete Example Travel Card?'});
  await expect(renamed.getByRole('definition')).toHaveText(['Example Travel Card', '3', '1']);
  await expect(renamed.getByRole('button', {name: 'Hide it instead'})).toHaveCount(0);
  await renamed.getByRole('button', {name: 'Cancel'}).click();
  await accounts.hideSwitch.click();
  await expect(accounts.hideSwitch).not.toBeChecked();

  await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
  const instead = renamed.getByRole('button', {name: 'Hide it instead'});
  await expect(instead).toBeEnabled();
  await animationsSettled(renamed);
  const places = async () => [await boxOf(renamed), await boxOf(instead)];
  const before = await places();
  await patchCard(page, {isHidden: true});
  await reopenTab(page);
  await expect(instead).toBeDisabled();
  expect(await places()).toEqual(before);
  expect(removals).toEqual([]);
});

test('deletes an imported account once DELETE is typed, which a failure keeps and closing empties', async ({
  page,
  freshAccount: _account,
}) => {
  await errorReply(page, `${API_URL}/bank-connections/*/accounts/*`, {
    method: 'DELETE',
    times: 1,
    body: {statusCode: 500, message: 'Internal server error'},
  });
  const removals = accountRemovals(page);
  const cardId = await importedCard(page);
  const {accounts, dialog} = await askToDelete(page);
  const {typedDelete} = accounts;
  const confirm = dialog.getByRole('button', {name: /^(Delete account|Try again)$/});
  await expect(dialog.getByRole('definition')).toHaveText(['Example Card', '3', '1']);
  await typedDelete.fill('delete');
  await expect(confirm).toBeDisabled();
  await typedDelete.press('Enter');
  await typedDelete.fill(' DELETE ');
  expect(removals).toEqual([]);
  await animationsSettled(dialog);
  const before = await boxOf(confirm);
  await confirm.click();
  const failure = dialog.getByRole('alert');
  await expect(failure).toContainText("Couldn't delete Example Card. Try again.");
  const line = await boxOf(failure);
  expect(line.y + line.height).toBeLessThanOrEqual(before.y);
  expect(layoutShifts(before, await boxOf(confirm))).toEqual([]);
  await expect(typedDelete).toHaveValue(' DELETE ');
  await expect(page).toHaveURL(new RegExp(`/accounts\\?accountId=${cardId}$`));
  await dialog.getByRole('button', {name: 'Cancel'}).click();
  await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
  await expect(typedDelete).toHaveValue('');
  await typedDelete.fill('DELETE');
  const releaseReads = await holdRequests(page, `${API_URL}/bank-imports`, {method: 'GET'});
  try {
    await confirm.click();
    await expect.poll(() => releaseReads.held.length).toBe(1);
    await expect(page.getByText('Example Card deleted with its 3 transactions')).toBeVisible();
    expect(removals).toEqual([{confirmation: 'DELETE'}, {confirmation: 'DELETE'}]);
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(accounts.panel).toHaveCount(0);
  } finally {
    releaseReads();
  }
  await expect(accounts.accounts).toHaveCount(1);
});

test('an imported account can be deleted only once its imports are counted after the question opened, and a failed count is tried again there', async ({
  page,
  freshAccount: _account,
}) => {
  await importedCard(page);
  const url = `${API_URL}/bank-imports`;
  const release = await holdRequests(page, url, {
    method: 'GET',
    then: (route) => fulfillJson<ErrorResponse>(route, TOO_MANY_REQUESTS, 429),
  });
  const answerOlder = await holdRequests(page, url, {
    method: 'GET',
    times: 1,
    then: (route) => fulfillJson<BankImportList>(route, {imports: [], mapper: false}),
  });
  const {accounts, dialog} = await askToDelete(page);
  const confirm = dialog.getByRole('button', {name: 'Delete account'});
  const facts = dialog.getByRole('definition');
  try {
    await accounts.typedDelete.fill('DELETE');
    await expect(facts).toHaveText(['Example Card', '3', '…']);
    await expect(page.locator('[data-property]', {hasText: 'Balance'})).toBeVisible();
    await expect(confirm).toBeDisabled();
    await expect.poll(() => release.held.length).toBe(1);
    answerOlder();
    await (await answerOlder.held[0].response())?.finished();
    await nextFrames(page);
    await expect(facts).toHaveText(['Example Card', '3', '…']);
    await expect(confirm).toBeDisabled();
  } finally {
    answerOlder();
    release();
  }
  await expect(dialog).toContainText("Couldn't load your imports");
  await expect(facts).toHaveText(['Example Card', '3', '…']);
  await expect(confirm).toBeDisabled();
  await page.unroute(url);
  await dialog.getByRole('button', {name: 'Try again'}).click();
  await expect(facts).toHaveText(['Example Card', '3', '1']);
  await expect(confirm).toBeEnabled();
});

const PRESSES = [
  {
    by: 'Space',
    begin: (page: Page) => page.keyboard.down('Space'),
    end: (page: Page) => page.keyboard.up('Space'),
  },
  {
    by: 'the mouse',
    begin: (page: Page) => page.mouse.down(),
    end: (page: Page) => page.mouse.up(),
  },
];

for (const {by, begin, end} of PRESSES)
  test(`while an imported account is counted again after a sync, the button to delete it keeps the focus, and a press by ${by} begun meanwhile deletes nothing`, async ({
    page,
    freshAccount: _account,
  }) => {
    const removals = accountRemovals(page);
    const {accounts: imported} = await importStatements(page.request, [
      statementFile(
        'card.xml',
        camt053({
          iban: EXAMPLE_IBAN,
          entries: [{amount: '-12.50', day: daysAgo(10), info: 'Example Shop'}],
        }),
      ),
    ]);
    const connections = await watchConnections(page);
    await page.goto(`/accounts?accountId=${imported[0].id}`);
    const accounts = accountsPage(page);
    await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
    const dialog = page.getByRole('alertdialog');
    const confirm = dialog.getByRole('button', {name: 'Delete account'});
    const count = dialog.getByRole('definition').nth(1);
    await accounts.typedDelete.fill('DELETE');
    await expect(count).toHaveText('1');
    await expect(confirm).toBeEnabled();
    await confirm.hover();
    await confirm.focus();
    const answerNewCount = await holdRequests(page, /\/bank-transactions\?/, {method: 'GET'});
    const syncedNow = new Date().toISOString();
    let readsOfNewSync = 0;
    connections.change = () => {
      readsOfNewSync++;
      return {lastSyncedAt: syncedNow};
    };
    try {
      await expect
        .poll(async () => {
          if (readsOfNewSync === 0) await reopenTab(page);
          return readsOfNewSync;
        })
        .toBeGreaterThan(0);
      await expect(count).toHaveText('…');
      await expect(confirm).toBeDisabled();
      await nextFrames(page);
      await expect(confirm).toBeFocused();
      await page.keyboard.press('Enter');
      await begin(page);
    } finally {
      answerNewCount();
    }
    await expect(count).toHaveText('1');
    await expect(confirm).toBeEnabled();
    await end(page);
    await nextFrames(page);
    expect(removals).toEqual([]);
    await expect(confirm).toBeFocused();
    await page.keyboard.press('Enter');
    await expect.poll(() => removals).toEqual([{confirmation: 'DELETE'}]);
  });

test('an import shared with a deleted account counts as going with the other one, which waits for that count', async ({
  page,
  freshAccount: _account,
}) => {
  await importedCard(page);
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  await expect(accounts.accounts).toHaveCount(2);
  await accounts.accounts.filter({hasNotText: 'Example Card'}).click();
  await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
  await accounts.typedDelete.fill('DELETE');
  const other = page.getByRole('alertdialog').getByRole('button', {name: 'Delete account'});
  await expect(other).toBeEnabled();
  const url = `${API_URL}/bank-imports`;
  const release = await holdRequests(page, url, {
    method: 'GET',
    then: (route) => fulfillJson<ErrorResponse>(route, TOO_MANY_REQUESTS, 429),
  });
  const dialog = page.getByRole('alertdialog', {name: 'Delete Example Card?'});
  const confirm = dialog.getByRole('button', {name: 'Delete account'});
  const facts = dialog.getByRole('definition');
  try {
    await other.click();
    await expect(accounts.panel).toHaveCount(0);
    await accounts.account('Example Card').click();
    await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
    await accounts.typedDelete.fill('DELETE');
    await expect(facts).toHaveText(['Example Card', '3', '…']);
    await expect(confirm).toBeDisabled();
  } finally {
    release();
  }
  await expect(dialog).toContainText("Couldn't load your imports");
  await expect(confirm).toBeDisabled();
  await page.unroute(url);
  await dialog.getByRole('button', {name: 'Try again'}).click();
  await expect(facts).toHaveText(['Example Card', '3', '2']);
  await expect(confirm).toBeEnabled();
});

test('an imported account deleted while another of its steps is open closes the panel', async ({
  page,
  freshAccount: _account,
}) => {
  await importedCard(page);
  const {accounts, dialog} = await askToDelete(page);
  const release = await holdRequests(page, `${API_URL}/bank-connections/*/accounts/*`, {
    method: 'DELETE',
  });
  try {
    await accounts.typedDelete.fill('DELETE');
    await dialog.getByRole('button', {name: 'Delete account'}).click();
    await expect.poll(() => release.held.length).toBe(1);
    await page.keyboard.press('Escape');
    await expect(dialog).toHaveCount(0);
    await accounts.edit('Name').click();
    await expect(accounts.accountName).toBeVisible();
  } finally {
    release();
  }
  await expect(page.getByText('Example Card deleted with its 3 transactions')).toBeVisible();
  await expect(accounts.panel).toHaveCount(0);
  await expect(page).toHaveURL(/\/accounts$/);
});
