import type {Locator, Page} from '@playwright/test';
import {
  BANK_ACCOUNT_JOIN_UNDO_ERROR_MESSAGES,
  type BankAccountJoinRequest,
  type TestBankAccountInput,
  type TestBankDataRequest,
  type TestBankDataResponse,
  type TestBankTransactionInput,
  type UpdateBankAccountRequest,
} from '@wisp/contracts';

import {API_URL, APP_ORIGIN_HEADERS, accountsPage, addDataPage, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {
  errorReply,
  fulfillError,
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
  animationsSettled,
  boxOf,
  dragFingerDown,
  expectNoHorizontalOverflow,
  pageScroller,
} from '../../utils/layout';
import {EXAMPLE_IBAN} from '../../utils/statement-files';
import {toasts} from '../../utils/toasts';

const BANK = 'Example Bank';
const QUESTION = 'Join accounts you already import?';

const rows = (count: number, from: string, through: string): TestBankTransactionInput[] =>
  [from, ...Array<string>(Math.max(count - 2, 0)).fill('2025-05-01'), through]
    .slice(0, count)
    .map((bookingDate) => ({amount: '-5.00', bookingDate}));

async function importedAtBank(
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

async function expectListCentred(dialog: Locator) {
  const [outer, list] = await Promise.all([boxOf(dialog), boxOf(dialog.getByRole('list'))]);
  const left = list.x - outer.x;
  const right = outer.x + outer.width - (list.x + list.width);
  expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
}

async function scrollList(page: Page, list: Locator, dialog: Locator, width: number) {
  const box = await boxOf(list);
  const middle = {x: box.x + box.width / 2, y: box.y + box.height / 2};
  if (width > 640 || page.context().browser()?.browserType().name() !== 'chromium') {
    await page.mouse.move(middle.x, middle.y);
    await page.mouse.wheel(0, 2000);
    return;
  }
  await animationsSettled(dialog);
  await dragFingerDown(page, middle, -box.height * 0.4);
}

const JOIN_URL = `${API_URL}/bank-connections/join`;

test.use({serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await mockBankRefresh(page);
});

async function bankWithImportedAccounts(
  page: Page,
  bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>,
) {
  const synced = await bankData({
    bankName: BANK,
    accounts: [
      {name: 'K. Example', cashAccountType: 'CACC', maskedIdentifier: 'NL** **** **** 1234'},
      {name: 'K. Example', cashAccountType: 'SVGS', maskedIdentifier: 'NL** **** **** 5678'},
      {
        name: 'K. Example',
        cashAccountType: 'CARD',
        iban: EXAMPLE_IBAN,
        maskedIdentifier: 'NL** **** **** 9012',
      },
    ],
  });
  const [syncedChecking, syncedSavings, syncedCard] = synced.bankAccounts.map(({id}) => id);
  const [importedCurrent, importedWallet, importedPot] = await importedAtBank(page, bankData, [
    {
      name: 'Example Current',
      iban: EXAMPLE_IBAN,
      transactionsFetchedThrough: '2025-10-31',
      transactions: rows(21, '2025-01-03', '2025-10-31'),
    },
    {
      name: 'Example Wallet',
      cashAccountType: 'SVGS',
      transactions: rows(1, '2025-06-01', '2025-06-01'),
    },
    {name: 'Example Pot', transactions: rows(8, '2025-01-02', '2025-10-31')},
  ]);
  return {syncedChecking, syncedSavings, syncedCard, importedCurrent, importedWallet, importedPot};
}

function recordJoinAnswers(page: Page) {
  const answers: unknown[] = [];
  page.on('request', (request) => {
    if (request.url() === JOIN_URL) answers.push(request.postDataJSON());
  });
  return answers;
}

const questionOf = (page: Page) =>
  page.getByRole('dialog', {name: QUESTION}).or(page.getByRole('complementary', {name: QUESTION}));

const joinDialog = (page: Page) => {
  const dialog = questionOf(page);
  const into = dialog.getByRole('radiogroup', {name: 'Join Example Pot into'});
  return {
    dialog,
    entries: dialog.getByRole('list').locator(':scope > li'),
    into,
    option: (text: string) => into.getByRole('radio').filter({hasText: text}),
  };
};

for (const width of [1440, 390]) {
  test(`after a bank's approval, asks which imported account joins which of its accounts, and Not now joins none and leaves a Review line, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await bankWithImportedAccounts(page, bankData);
    const answers = recordJoinAnswers(page);

    await page.goto('/accounts?result=connected');
    const {dialog, entries, into} = joinDialog(page);
    await expect(dialog).toContainText(
      `Joining turns the two into one account. Your imported transactions stay, and new ones come from ${BANK}. ` +
        `For days in both, the bank's transactions are kept, with your categories, notes and tags.`,
    );
    await expect(addDataPage(page).root).toHaveCount(0);
    await expect(entries).toHaveCount(3);
    await expectListCentred(dialog);
    await expect(entries.nth(0)).toContainText(
      'Example CurrentImported · 21 transactions, 3 Jan – 31 Oct 2025',
    );
    await expect(entries.nth(0)).toContainText('K. Example · CardSynced · ••9012');
    await expect(entries.nth(0)).toContainText('Same IBAN');
    await expect(entries.nth(0).getByRole('checkbox')).toBeChecked();
    await expect(entries.nth(1)).toContainText(
      'Example WalletImported · 1 transaction, 1 Jun 2025',
    );
    await expect(entries.nth(1)).toContainText('K. Example · SavingsSynced · ••5678');
    await expect(entries.nth(1)).toContainText('Same bank and currency');
    await expect(entries.nth(1).getByRole('checkbox')).not.toBeChecked();
    await expect(into.getByRole('radio')).toHaveCount(3);
    await expect(into.getByRole('radio', {name: 'Keep apart'})).toBeChecked();
    await animationsSettled(dialog);
    const effect = await boxOf(dialog.getByText('Joining turns the two into one account.'));
    expect(effect.y + effect.height).toBeLessThanOrEqual((await boxOf(entries.first())).y);
    await expectNoHorizontalOverflow(page);
    await dialog.getByRole('button', {name: 'Not now'}).click();
    await expect(dialog).toBeHidden();
    const accounts = accountsPage(page);
    const review = accounts.bank(BANK).getByText(/^You may already import/);
    await expect(review).toContainText('import 3 of these accounts');
    expect(answers).toEqual([]);

    await accounts.account('Example Pot').click();
    await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
    await accounts.typedDelete.fill('DELETE');
    await accounts.removal.getByRole('button', {name: 'Delete account'}).click();
    await expect(review).toContainText('import 2 of these accounts');
  });

  test(`Back, Escape and Close leave the question for later and return to Review, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await bankWithImportedAccounts(page, bankData);
    const answers = recordJoinAnswers(page);
    await page.goto('/accounts');
    const {dialog} = joinDialog(page);
    const review = accountsPage(page).bank(BANK).getByRole('button', {name: 'Review'});
    for (const leave of [
      () => page.goBack(),
      () => page.keyboard.press('Escape'),
      () => dialog.getByRole('button', {name: 'Close'}).click(),
      async () => {
        await page.reload();
        await dialog.getByRole('button', {name: 'Not now'}).click();
      },
    ]) {
      await review.click();
      await expect(dialog.getByRole('heading', {name: QUESTION})).toBeFocused();
      await leave();
      await expect(dialog).toBeHidden();
      await expect(page).toHaveURL(/\/accounts$/);
      await expect(review).toBeFocused();
    }
    expect(answers).toEqual([]);
  });

  test(`after another bank's approval, keeps a Review line for the accounts not answered instead of asking, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await bankWithImportedAccounts(page, bankData);
    await bankData({
      bankName: 'Example Second Bank',
      syncStatus: 'SUCCEEDED',
      accounts: [{name: 'Example Second'}],
    });

    await page.goto('/accounts?result=connected');
    await expect(addDataPage(page).heading('Example Second Bank connected')).toBeFocused();
    await expect(joinDialog(page).dialog).toHaveCount(0);
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    await expect(accounts.bank('Example Second Bank')).toBeVisible();
    await expect(joinDialog(page).dialog).toHaveCount(0);
    await expect(
      accounts.bank(BANK).getByText('You may already import 3 of these accounts'),
    ).toBeVisible();
    await expect(accounts.account('Example Current')).toContainText('Imported');
  });

  test(`Review joins the ticked accounts after a failed try, keeps the rest apart and drops the Review line, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    const {
      syncedChecking,
      syncedSavings,
      syncedCard,
      importedCurrent,
      importedWallet,
      importedPot,
    } = await bankWithImportedAccounts(page, bankData);
    const answers = recordJoinAnswers(page);
    await errorReply(page, `${API_URL}/bank-connections/join`, {
      times: 1,
      body: {statusCode: 500, message: 'Internal server error'},
    });

    await page.goto('/accounts');
    const accounts = accountsPage(page);
    const review = accounts.bank(BANK).getByText('You may already import 3 of these accounts');
    await expect(review).toBeVisible();
    await accounts.bank(BANK).getByRole('button', {name: 'Review'}).click();
    const {dialog, entries, option} = joinDialog(page);
    const confirm = dialog.getByRole('button', {name: /^Join|^Keep all apart|^Try again/});
    await expect(confirm).toHaveAccessibleName('Join 1 account');
    await entries.nth(1).getByRole('checkbox').click();
    await expect(confirm).toHaveAccessibleName('Join 2 accounts');
    await option('••5678').click();
    await expect(confirm).toHaveAccessibleName('Join 3 accounts');
    await option('••1234').click();
    await expect(option('••5678')).not.toBeChecked();
    await expect(confirm).toHaveAccessibleName('Join 3 accounts');
    const once = dialog.getByRole('status');
    await expect(once).toHaveText('');
    await animationsSettled(dialog);
    const places = () => Promise.all([confirm, entries.first(), once].map(boxOf));
    const allJoined = await places();
    await entries.nth(1).getByRole('checkbox').click();
    await expect(once).toHaveText("You won't be asked again.");
    expect(await places()).toEqual(allJoined);
    await entries.nth(1).getByRole('checkbox').click();
    await expect(once).toHaveText('');
    await entries.nth(0).getByRole('checkbox').click();
    await entries.nth(1).getByRole('checkbox').click();
    await option('Keep apart').click();
    await expect(confirm).toHaveAccessibleName('Keep all apart');
    await entries.nth(0).getByRole('checkbox').click();
    await option('••1234').click();
    await expect(confirm).toHaveAccessibleName('Join 2 accounts');
    await confirm.click();
    await expect(dialog.getByRole('alert')).toContainText("Couldn't join the accounts. Try again.");
    await confirm.click();
    await expect(dialog).toBeHidden();
    const pair = (importedAccountId: string, syncedAccountId: string) => ({
      importedAccountId,
      syncedAccountId,
    });
    const answer: BankAccountJoinRequest = {
      join: [pair(importedCurrent, syncedCard), pair(importedPot, syncedChecking)],
      keepApart: [pair(importedWallet, syncedSavings), pair(importedPot, syncedSavings)],
    };
    expect(answers).toEqual([answer, answer]);
    await expect(review).toHaveCount(0);
    await expect(accounts.account('Example Current')).toHaveCount(0);
    await expect(accounts.account('Example Pot')).toHaveCount(0);
    await expect(accounts.account('Example Wallet')).toBeVisible();
    await expectAccessible(page);
  });

  test(`a refused join says why in the question and keeps the choices, and offline nothing can be joined, at ${width}px`, async ({
    page,
    context,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await bankWithImportedAccounts(page, bankData);
    await page.goto('/accounts');
    await accountsPage(page).bank(BANK).getByRole('button', {name: 'Review'}).click();
    const {dialog, entries} = joinDialog(page);
    await entries.nth(1).getByRole('checkbox').click();
    const confirm = dialog.getByRole('button', {name: /^Join|^Try again/});
    for (const [code, why, next] of [
      ['sync_running', 'Bank sync is in progress. Try again in a moment.', 'Try again'],
      ['join_unavailable', 'Some of these accounts can no longer be joined.', 'Join 2 accounts'],
    ]) {
      await errorReply(page, JOIN_URL, {times: 1, body: {statusCode: 409, message: why, code}});
      await confirm.click();
      await expect(dialog.getByRole('alert')).toHaveText(why);
      await expect(confirm).toHaveAccessibleName(next);
      await expect(entries.nth(1).getByRole('checkbox')).toBeChecked();
    }
    await context.setOffline(true);
    await expect(dialog.getByRole('button', {name: /^Offline/})).toBeDisabled();
  });

  test(`with many imported accounts to ask about, keeps the question and its answer in view and scrolls the list, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: width > 640 ? 768 : 844});
    await bankData({
      bankName: BANK,
      accounts: [{name: 'K. Example', maskedIdentifier: 'NL** **** **** 1234'}],
    });
    await importedAtBank(
      page,
      bankData,
      Array.from({length: 12}, (_, index) => ({
        name: `Example Account ${index + 1}`,
        transactions: rows(10, '2025-01-01', '2025-06-30'),
      })),
    );
    await page.goto('/accounts?result=connected');
    const {dialog} = joinDialog(page);
    await expect(dialog.getByRole('list').locator(':scope > li')).toHaveCount(12);
    const inView = [
      dialog.getByRole('heading', {name: QUESTION}),
      dialog.getByRole('button', {name: 'Keep all apart'}),
    ];
    for (const part of [
      ...inView,
      dialog.getByText('Joining turns the two into one account.'),
      dialog.getByRole('button', {name: 'Not now'}),
    ])
      await expect(part).toBeInViewport({ratio: 1});
    const list = dialog.getByRole('group', {name: QUESTION});
    expect(await list.evaluate((element) => element.scrollHeight > element.clientHeight)).toBe(
      true,
    );
    await expectListCentred(dialog);
    await scrollList(page, list, dialog, width);
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect(await pageScroller(page).evaluate((element) => element.scrollTop)).toBe(0);
    for (const part of inView) await expect(part).toBeInViewport({ratio: 1});
  });
}

test('with large text on a small phone, both answers have one text size and each tick stands beside the imported name', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 320, height: 640});
  await bankWithImportedAccounts(page, bankData);
  await page.goto('/accounts?result=connected');
  const {dialog, entries} = joinDialog(page);
  await expect(entries).toHaveCount(3);
  await page.evaluate(() => (document.documentElement.style.fontSize = '150%'));
  await animationsSettled(dialog);
  const sizeOf = (name: string) =>
    dialog.getByRole('button', {name}).evaluate((button) => getComputedStyle(button).fontSize);
  expect(await sizeOf('Not now')).toBe(await sizeOf('Join 1 account'));
  const tick = await boxOf(entries.first().locator('[data-tick]'));
  const name = await boxOf(entries.first().getByText('Example Current', {exact: true}));
  expect(Math.abs(tick.y + tick.height / 2 - (name.y + name.height / 2))).toBeLessThanOrEqual(1);
});

test('the question counts the accounts again before they can be joined, and a failed count is tried again there', async ({
  page,
  bankData,
}) => {
  await bankWithImportedAccounts(page, bankData);
  await page.goto('/accounts');
  const review = accountsPage(page).bank(BANK).getByRole('button', {name: 'Review'});
  await expect(review).toBeVisible();
  const url = `${API_URL}/bank-connections/join-candidates`;
  const release = await holdRequests(page, url, {then: (route) => fulfillError(route, 429)});
  const {dialog, entries, option} = joinDialog(page);
  const confirm = dialog.getByRole('button', {name: 'Join 1 account'});
  const tick = entries.first().getByRole('checkbox');
  try {
    await review.click();
    await expect(entries.first()).toContainText('Example CurrentImported · … transactions');
    for (const locked of [confirm, tick, option('Keep apart')]) await expect(locked).toBeDisabled();
    await expect(tick).toHaveCSS('opacity', '1');
  } finally {
    release();
  }
  await expect(dialog).toContainText("Couldn't load your accounts");
  await expect(confirm).toBeDisabled();
  await page.unroute(url);
  await dialog.getByRole('button', {name: 'Try again'}).click();
  await expect(entries.first()).toContainText('Imported · 21 transactions, 3 Jan – 31 Oct 2025');
  for (const free of [confirm, tick, option('Keep apart')]) await expect(free).toBeEnabled();
});

test('a join that stopped halfway keeps asking about the accounts that are left', async ({
  page,
  bankData,
}) => {
  await bankWithImportedAccounts(page, bankData);
  const release = await holdRequests(page, JOIN_URL, {
    method: 'POST',
    times: 1,
    then: async (route) => {
      const {join} = route.request().postDataJSON() as BankAccountJoinRequest;
      await route.fetch({postData: {join: join.slice(0, 1), keepApart: []}});
      await fulfillError(route, 500);
    },
  });
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  await accounts.bank(BANK).getByRole('button', {name: 'Review'}).click();
  const {dialog, entries, option} = joinDialog(page);
  await entries.nth(1).getByRole('checkbox').click();
  try {
    await dialog.getByRole('button', {name: 'Join 2 accounts'}).click();
    await expect.poll(() => release.held.length).toBe(1);
    for (const choice of [entries.nth(1).getByRole('checkbox'), option('Keep apart')])
      await expect(choice).toHaveCSS('opacity', '0.5');
  } finally {
    release();
  }
  await expect(dialog.getByRole('alert')).toContainText("Couldn't join the accounts. Try again.");
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText('Example Wallet');
  await dialog.getByRole('button', {name: 'Try again'}).click();
  await expect(dialog).toBeHidden();
  await expect(accounts.account('Example Current')).toHaveCount(0);
  await expect(accounts.account('Example Wallet')).toHaveCount(0);
  await expect(accounts.account('Example Pot')).toBeVisible();
});

test('a join that finishes after the owner went to another page leaves them there', async ({
  page,
  bankData,
}) => {
  await bankWithImportedAccounts(page, bankData);
  await page.goto('/accounts');
  await accountsPage(page).bank(BANK).getByRole('button', {name: 'Review'}).click();
  const release = await holdRequests(page, JOIN_URL, {method: 'POST', times: 1});
  try {
    await joinDialog(page).dialog.getByRole('button', {name: 'Join 1 account'}).click();
    await expect.poll(() => release.held.length).toBe(1);
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Transactions'})
      .click();
    await expect(page.getByRole('heading', {name: 'Transactions', level: 1})).toBeVisible();
  } finally {
    release();
  }
  await requestsAnswered(page);
  await animationsSettled(page.locator('main'));
  await expect(page).toHaveURL(/\/transactions/);
});

async function sameAccountTwice(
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

async function reviewAndJoin(page: Page) {
  await accountsPage(page).bank(BANK).getByRole('button', {name: 'Review'}).click();
  const {dialog} = joinDialog(page);
  await dialog.getByRole('button', {name: 'Join 1 account'}).click();
  await expect(dialog).toBeHidden();
}

function undoPart(page: Page) {
  const accounts = accountsPage(page);
  const offer = accounts.panel.getByText(
    /^Joined with an account you imported\. You can undo this until \d{2}:\d{2}\.$/,
  );
  return {accounts, offer, undo: accounts.panel.getByRole('button', {name: 'Undo join'})};
}

async function joinedCard(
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

test('the details of an imported account move on to the account it was joined into, stay there after Undo, and Back closes them', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const {syncedAccountId} = await sameAccountTwice(page, bankData);
  await page.goto('/accounts');
  const {accounts, offer, undo} = undoPart(page);
  await accounts.account('Example Current').click();
  await expect(accounts.hideSwitch).toBeVisible();
  await reviewAndJoin(page);
  await expect(offer).toBeVisible();
  await expect(page).toHaveURL(new RegExp(`accountId=${syncedAccountId}`));
  await undo.click();
  await expect(offer).toHaveCount(0);
  await expect(accounts.account('Example Current')).toBeVisible();
  await expect(accounts.panel).toContainText('Example Checking');
  await page.goBack();
  await expect(accounts.panel).toHaveCount(0);
  await expect(page).toHaveURL(/\/accounts$/);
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
  await expect(dialog.getByRole('button', {name: 'Join 1 account'})).toBeEnabled();
  await transformBankConnections(page, (connections) =>
    connections.map((connection) => ({
      ...connection,
      bankAccounts: connection.bankAccounts.filter(({id}) => id !== syncedAccountId),
    })),
  );
  await dialog.getByRole('button', {name: 'Join 1 account'}).click();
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

const UNDO_URL = `${API_URL}/bank-connections/join/undo/*`;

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

test('a review of another bank, opened while a join is sent, has its own answer and no failure of the first', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 900});
  const second = 'Example Second Bank';
  await bankWithImportedAccounts(page, bankData);
  await bankData({bankName: second, accounts: [{name: 'Example Second'}]});
  await importedAtBank(page, bankData, [{name: 'Example Jar'}], second);
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  const {dialog, entries} = joinDialog(page);
  await accounts.bank(BANK).getByRole('button', {name: 'Review'}).click();
  const release = await holdRequests(page, JOIN_URL, {
    method: 'POST',
    then: (route) => fulfillError(route, 500),
  });
  try {
    await dialog.getByRole('button', {name: 'Join 1 account'}).click();
    await expect.poll(() => release.held.length).toBe(1);
    await accounts.bank(second).getByRole('button', {name: 'Review'}).click();
    await expect(entries).toHaveCount(1);
    await expect(dialog.getByRole('button', {name: 'Keep all apart'})).toBeEnabled();
  } finally {
    release();
  }
  await expect(toasts(page)).toContainText("Couldn't join the accounts. Try again.");
  await expect(dialog.getByRole('alert').filter({hasText: /./})).toHaveCount(0);
  await expect(dialog.getByRole('button', {name: 'Keep all apart'})).toBeEnabled();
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
  await page.clock.install({time: Date.now() + 2 * 3_600_000});
  const {accounts, offer} = await joinedCard(page, bankData);
  await skipClock(page, '01:01:00');
  await expect(offer).toBeVisible();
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
