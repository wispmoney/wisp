import type {Locator, Page} from '@playwright/test';
import {
  type BankAccountJoinRequest,
  type TestBankDataRequest,
  type TestBankDataResponse,
} from '@wisp/contracts';

import {API_URL, accountsPage, addDataPage, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {
  errorReply,
  fulfillError,
  holdRequests,
  mockBankRefresh,
  transformBankConnections,
} from '../../utils/api-mocks';
import {reopenTab} from '../../utils/bank-refresh';
import {requestsAnswered} from '../../utils/clock';
import {
  BANK,
  JOIN_URL,
  QUESTION,
  importedAtBank,
  joinDialog,
  rows,
  sameAccountTwice,
} from '../../utils/join-accounts';
import {
  animationsSettled,
  boxOf,
  dragFingerDown,
  expectNoHorizontalOverflow,
  pageScroller,
} from '../../utils/layout';
import {EXAMPLE_IBAN} from '../../utils/statement-files';
import {toasts} from '../../utils/toasts';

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
      "Joining turns the two into one account. For days in both, the bank's transactions are kept, with your categories, notes and tags.",
    );
    await expect(addDataPage(page).root).toHaveCount(0);
    await expect(entries).toHaveCount(3);
    await expectListCentred(dialog);
    await expect(entries.nth(0)).toContainText(
      'Example CurrentImported · 21 transactions, 3 Jan – 31 Oct 2025',
    );
    await expect(entries.nth(0)).toContainText(
      /Joins into.*K\. Example\s· CardSynced\s· ••9012\s· Same IBAN/,
    );
    await expect(entries.nth(0).getByRole('checkbox')).toBeChecked();
    await expect(entries.nth(1)).toContainText(
      'Example WalletImported · 1 transaction, 1 Jun 2025',
    );
    await expect(entries.nth(1)).toContainText(
      /Stays apart from.*K\. Example\s· SavingsSynced\s· ••5678\s· Same bank and currency/,
    );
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
    const review = accounts.bank(BANK).getByText(/may be duplicates$/);
    await expect(review).toHaveText('3 accounts may be duplicates');
    expect(answers).toEqual([]);

    await accounts.account('Example Pot').click();
    await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
    await accounts.typedDelete.fill('DELETE');
    await accounts.removal.getByRole('button', {name: 'Delete account'}).click();
    await expect(review).toHaveText('2 accounts may be duplicates');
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
    await expect(accounts.bank(BANK).getByText('3 accounts may be duplicates')).toBeVisible();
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
    const review = accounts.bank(BANK).getByText('3 accounts may be duplicates');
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
    const wallet = entries.nth(1).getByRole('status');
    await expect(wallet).toHaveText(/keeps its name and balance/);
    await animationsSettled(dialog);
    const places = () => Promise.all([confirm, entries.first(), entries.nth(2), wallet].map(boxOf));
    const allJoined = await places();
    await entries.nth(1).getByRole('checkbox').click();
    await expect(wallet).toHaveText("You won't be asked again.");
    expect(await places()).toEqual(allJoined);
    await entries.nth(1).getByRole('checkbox').click();
    await expect(wallet).toHaveText(/keeps its name and balance/);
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

  test(`a refused join says why in the question and keeps the choices, offline nothing can be joined, and an account deleted later has no details, at ${width}px`, async ({
    page,
    context,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    const {importedCurrent} = await bankWithImportedAccounts(page, bankData);
    await page.goto('/accounts');
    await accountsPage(page).bank(BANK).getByRole('button', {name: 'Review'}).click();
    const {dialog, entries} = joinDialog(page);
    await entries.nth(1).getByRole('checkbox').click();
    const confirm = dialog.getByRole('button', {name: /^Join|^Try again/});
    for (const [code, why, next] of [
      ['sync_running', 'Bank sync is in progress. Try again in a moment.', 'Try again'],
      ['join_unavailable', "Some of these accounts can't be joined any more.", 'Join 2 accounts'],
    ]) {
      await errorReply(page, JOIN_URL, {
        times: 1,
        status: 409,
        body: {statusCode: 409, message: why, code},
      });
      await confirm.click();
      await expect(dialog.getByRole('alert')).toHaveText(why);
      await expect(confirm).toHaveAccessibleName(next);
      await expect(entries.nth(1).getByRole('checkbox')).toBeChecked();
    }
    await context.setOffline(true);
    await expect(dialog.getByRole('button', {name: /^Offline/})).toBeDisabled();
    await context.setOffline(false);

    await dialog.getByRole('button', {name: 'Not now'}).click();
    await expect(dialog).toBeHidden();
    const accounts = accountsPage(page);
    await accounts.account('Example Current').click();
    await expect(accounts.hideSwitch).toBeVisible();
    await transformBankConnections(page, (connections) =>
      connections.map((connection) => ({
        ...connection,
        bankAccounts: connection.bankAccounts.filter(({id}) => id !== importedCurrent),
      })),
    );
    await reopenTab(page);
    await expect(accounts.panel).toContainText("Couldn't find this account");
    await expect(page).toHaveURL(new RegExp(`accountId=${importedCurrent}`));
  });

  test(`the question about one account says which way it joins and what is left, and keeping the two apart that fails is tried again, at ${width}px`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await sameAccountTwice(page, bankData);
    await errorReply(page, JOIN_URL, {times: 1});
    await page.goto('/accounts');
    const bank = accountsPage(page).bank(BANK);
    await expect(bank).toContainText('1 account may be a duplicate');
    const review = bank.getByRole('button', {name: 'Review'});
    await review.click();
    const {dialog, entries} = joinDialog(page);
    const pair = entries.first();
    const join = pair.getByRole('checkbox', {name: 'Join these two'});
    const result = pair.getByRole('status');
    const confirm = dialog.getByRole('button', {name: /^Join into|^Keep apart/});
    const places = () => Promise.all([confirm, pair, join, result].map(boxOf));
    await expect(pair).toContainText(/Joins into.*Example Checking/);
    await expect(result).toHaveText(
      'Example Checking keeps its name and balance, and gets the transactions from your files.',
    );
    await expect(confirm).toHaveAccessibleName('Join into Example Checking');
    await animationsSettled(dialog);
    const joined = await places();
    await join.click();
    await expect(pair).toContainText(/Stays apart from.*Example Checking/);
    await expect(result).toHaveText("You won't be asked again.");
    await expect(confirm).toHaveAccessibleName('Keep apart');
    expect(await places()).toEqual(joined);
    await confirm.click();
    await expect(dialog.getByRole('alert')).toHaveText(
      "Couldn't keep the accounts apart. Try again.",
    );
    await dialog.getByRole('button', {name: 'Try again'}).click();
    await expect(dialog).toBeHidden();
    await expect(review).toHaveCount(0);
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

test('an account with several matches shows that it stays apart until one is chosen, and choosing moves nothing', async ({
  page,
  bankData,
}) => {
  await bankWithImportedAccounts(page, bankData);
  await page.goto('/accounts?result=connected');
  const {dialog, entries, option} = joinDialog(page);
  const pot = entries.nth(2);
  await expect(pot).toContainText('Stays apart from');
  await expect(pot).not.toContainText('Joins into');
  await expect(pot.getByRole('status')).toHaveText("You won't be asked again.");
  await option('••1234').hover();
  await animationsSettled(dialog);
  const places = () =>
    Promise.all([pot, option('••1234'), option('Keep apart'), pot.getByRole('status')].map(boxOf));
  const apart = await places();
  await option('••1234').click();
  await expect(pot).toContainText('Joins into');
  await expect(pot).not.toContainText('Stays apart from');
  expect(await places()).toEqual(apart);
});

test('with large text on a small phone, both answers have one text size and each tick stands beside what it means', async ({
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
  const name = await boxOf(entries.first().getByText('Join these two', {exact: true}));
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
    await expect(accounts.bank(second).getByText('1 account may be a duplicate')).toBeVisible();
    await accounts.bank(second).getByRole('button', {name: 'Review'}).click();
    await expect(entries).toHaveCount(1);
    await expect(dialog.getByRole('button', {name: 'Keep apart'})).toBeEnabled();
  } finally {
    release();
  }
  await expect(toasts(page)).toContainText("Couldn't join the accounts. Try again.");
  await expect(dialog.getByRole('alert').filter({hasText: /./})).toHaveCount(0);
  await expect(dialog.getByRole('button', {name: 'Keep apart'})).toBeEnabled();
});
