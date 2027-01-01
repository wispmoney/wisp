import type {Locator, Page, Request} from '@playwright/test';
import type {
  BankConnection,
  SetBankAccountBalanceRequest,
  UpdateBankAccountRequest,
} from '@wisp/contracts';
import {addDays, format} from 'date-fns';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  addDataPage,
  expect,
  settingsDialog,
  test,
} from '../../fixtures';
import {
  type MockMatch,
  errorReply,
  fulfillError,
  holdRequests,
  loseReplies,
  rateLimited,
} from '../../utils/api-mocks';
import {nextFrames} from '../../utils/bank-refresh';
import {skipClock} from '../../utils/clock';
import {expectCurrencyInside} from '../../utils/file-import';
import {animationsSettled, boxOf, expectNoHorizontalOverflow} from '../../utils/layout';
import {sent} from '../../utils/sent-requests';
import {
  EXAMPLE_IBAN,
  OTHER_IBAN,
  type Statement,
  camt053,
  importStatements,
  statementFile,
} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';

const UNCONFIRMED = "Couldn't confirm it. Check it before you try again.";
const CARD_IBAN = 'GB82WEST12345698765432';

const statement = (name: string, ...statements: Statement[]) =>
  statementFile(name, camt053(...statements));

const shopping = (day: string, amount = '-12.50') => ({amount, day, info: `Example Shop ${day}`});

async function countTimesOff(button: Locator) {
  const times = await button.evaluateHandle((element) => {
    const seen = {off: 0};
    new MutationObserver(() => {
      if (element.matches(":disabled, [aria-disabled='true']:not([aria-busy='true'])"))
        seen.off += 1;
    }).observe(element, {attributeFilter: ['disabled', 'aria-disabled', 'aria-busy']});
    return seen;
  });
  return () => times.evaluate(({off}) => off);
}

async function importAs(page: Page, alias: string, file: ReturnType<typeof statement>) {
  const {accounts} = await importStatements(page.request, [file]);
  const connections = (await (
    await page.request.get(`${API_URL}/bank-connections`)
  ).json()) as BankConnection[];
  const connectionId = connections.find(({provider}) => provider === 'file')!.id;
  const account = {connectionId, accountId: accounts[0].id};
  await rename(page, account, alias);
  return account;
}

type AccountIds = {connectionId: string; accountId: string};

async function rename(page: Page, {connectionId, accountId}: AccountIds, alias: string) {
  const named = await page.request.patch(
    `${API_URL}/bank-connections/${connectionId}/accounts/${accountId}`,
    {data: {alias} satisfies UpdateBankAccountRequest, headers: APP_ORIGIN_HEADERS},
  );
  expect(named.ok()).toBe(true);
}

const importRows = (scope: Page | Locator) =>
  scope.getByRole('region', {name: 'Imports'}).getByRole('listitem').getByRole('button');

test.describe('imports in Settings and on Accounts', () => {
  test.use({serviceWorkers: 'block', timezoneId: 'Europe/Amsterdam'});

  test('Settings › Data lists every import newest first and opens one, naming the accounts it went to', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{iban: EXAMPLE_IBAN, alias: 'Example Current'}]});
    await bankData({
      statementFiles: true,
      accounts: Array.from({length: 18}, (_, index) => {
        const day = `2026-09-${String(index + 2).padStart(2, '0')}`;
        return {
          name: `Example Older ${index + 1}`,
          importedAt: `${day}T08:00:00.000Z`,
          transactions: [{amount: '-12.50', bookingDate: day, description: `Example Shop ${day}`}],
        };
      }),
    });
    const first = statement('first.xml', {entries: [shopping('2026-09-01')]});
    await importStatements(page.request, [first]);
    await importStatements(page.request, [first]);
    await importStatements(page.request, [
      statement('current.xml', {entries: [shopping('2026-10-01'), shopping('2026-10-02')]}),
      statement('card.xml', {
        iban: OTHER_IBAN,
        entries: [shopping('2026-10-03'), shopping('2026-10-04'), shopping('2026-10-05')],
      }),
    ]);
    await page.goto('/settings/data');

    const rows = importRows(page);
    await expect(rows).toHaveCount(21);
    await expect(rows.nth(1)).toContainText('1 file · nothing new');
    await expect(rows.nth(1)).toContainText('Today');
    await expect(rows).toContainText([
      '2 files · 5 newToday',
      '1 file · nothing newToday',
      '1 file · 1 newToday',
      ...Array.from(
        {length: 18},
        (_, index) => new RegExp(`${19 - index} Sep( 2026)?\\s· Example Older ${18 - index}`),
      ),
    ]);

    await rows.first().click();
    const summary = addDataPage(page).showing('Statements imported');
    const wentTo = summary.getByRole('list', {name: 'Went to'}).getByRole('listitem');
    await expect(wentTo).toHaveCount(2);
    await expect(wentTo.nth(0)).toContainText('Example Current');
    await expect(wentTo.nth(1)).toContainText('New account · EUR · Unknown bank');
    await expectNoHorizontalOverflow(page);
    await addDataPage(page).leave();
  });

  test('Settings › Data removes an import after confirming, naming what it takes, also on a second try', async ({
    page,
    bankData,
  }) => {
    await bankData({accounts: [{iban: EXAMPLE_IBAN, alias: 'Example Current'}]});
    const first = statement('first.xml', {entries: [shopping('2026-09-01')]});
    await importStatements(page.request, [first]);
    await importStatements(page.request, [first]);
    const newest = await importStatements(page.request, [
      statement('current.xml', {entries: [shopping('2026-10-01'), shopping('2026-10-02')]}),
      statement('card.xml', {
        iban: OTHER_IBAN,
        entries: [shopping('2026-10-03'), shopping('2026-10-04'), shopping('2026-10-05')],
      }),
    ]);
    await errorReply(page, `**/bank-imports/${newest.id}`, {
      method: 'DELETE',
      times: 1,
      body: {statusCode: 500, message: 'Internal server error'},
    });
    await page.goto('/settings/data');

    const rows = importRows(page);
    await expect(rows).toHaveCount(3);
    await rows.first().click();
    const summary = addDataPage(page).showing('Statements imported');
    await summary.getByRole('button', {name: 'Delete import'}).click();
    const confirm = addDataPage(page).showing('Delete this import?');
    await expect(confirm).toBeVisible();
    await expect(confirm).toContainText(
      "This deletes the 5 transactions it added, and any changes you made to them. Any that bank sync has picked up since then are kept. This can't be undone.",
    );
    await expect(
      confirm.getByRole('list', {name: 'Deleted too'}).getByRole('listitem'),
    ).toHaveCount(1);
    const remove = confirm.getByRole('button', {name: 'Delete import'});
    await expect(remove).toBeEnabled();
    const timesOff = await countTimesOff(remove);
    await remove.click();
    const again = confirm.getByRole('button', {name: 'Try again'});
    await expect(confirm.getByText(UNCONFIRMED)).toBeVisible();
    await expect(again).toBeEnabled();
    expect(await timesOff(), 'the button stays on, or WebKit takes the focus from it').toBe(0);
    await expect(again).toBeFocused();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await again.click();
    await expect(page.getByText('Import deleted')).toBeVisible();
    await expect(confirm).toBeHidden();
    await expect(rows).toHaveCount(2);
    await expect(rows.first()).toContainText('1 file · nothing new');
    await expect(rows.filter({hasText: '2 files · 5 new'})).toHaveCount(0);
  });

  test('an import can be deleted only once what goes with it is read, by the names it has now, a failed read is tried again there, and the button keeps the focus while it waits', async ({
    page,
    freshAccount: _account,
  }) => {
    const account = await importAs(
      page,
      'Example Old Name',
      statement('current.xml', {entries: [shopping('2026-10-01'), shopping('2026-10-02')]}),
    );
    await page.goto('/settings/data');
    await importRows(page).first().click();
    const remove = addDataPage(page)
      .showing('Statement imported')
      .getByRole('button', {name: 'Delete import'});
    await expect(remove).toBeVisible();
    await rename(page, account, 'Example New Name');
    const removals = sent(page, 'DELETE', /^\/bank-imports\/[^/]+$/);
    const url = `${API_URL}/bank-imports`;
    const release = await holdRequests(page, url, {
      method: 'GET',
      then: (route) => fulfillError(route, 429),
    });
    const answerNames = await holdRequests(page, `${API_URL}/bank-connections`, {method: 'GET'});
    const question = addDataPage(page).showing('Delete this import?');
    const confirm = question.getByRole('button', {name: 'Delete import'});
    const goesToo = question.getByRole('list', {name: 'Deleted too'});
    try {
      await remove.click();
      await expect(question).toContainText('This deletes the … transactions it added');
      await expect(goesToo).toHaveCount(0);
      await expect(confirm).toBeDisabled();
    } finally {
      release();
    }
    await expect(question).toContainText("Couldn't load your imports");
    await expect(confirm).toBeDisabled();
    await page.unroute(url);
    try {
      const counted = page.waitForResponse(url);
      await question.getByRole('button', {name: 'Try again'}).click();
      await (await counted).finished();
      await nextFrames(page);
      await expect(question).toContainText('This deletes the … transactions it added');
      await expect(confirm).toBeDisabled();
      await confirm.focus();
      await expect(confirm).toBeFocused();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Space');
      await nextFrames(page);
      expect(removals).toEqual([]);
    } finally {
      answerNames();
    }
    await expect(question).toContainText('This deletes the 2 transactions it added');
    await expect(goesToo.getByRole('listitem')).toHaveText(['Example New NameDeleted too']);
    await expect(confirm).toBeEnabled();
    await expect(confirm).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByText('Import deleted')).toBeVisible();
  });

  const importsUrl = `${API_URL}/bank-imports`;

  async function askToDelete(page: Page) {
    const {id} = await importStatements(page.request, [
      statement('current.xml', {entries: [shopping('2026-10-01')]}),
    ]);
    await page.goto('/settings/data');
    await importRows(page).first().click();
    await addDataPage(page)
      .showing('Statement imported')
      .getByRole('button', {name: 'Delete import'})
      .click();
    const question = addDataPage(page).showing('Delete this import?');
    const confirm = question.getByRole('button', {name: 'Delete import'});
    await expect(confirm).toBeEnabled();
    return {question, confirm, url: `${importsUrl}/${id}`};
  }

  async function expectDeleted(page: Page, question: Locator) {
    await expect(toasts(page)).toHaveText(/^Import deleted/);
    await expect(question).toBeHidden();
    await expect(importRows(page)).toHaveCount(0);
  }

  test('an import whose deletion got no answer is deleted once the list no longer has it', async ({
    page,
    freshAccount: _account,
  }) => {
    const {question, confirm, url} = await askToDelete(page);
    await loseReplies(page, url, {method: 'DELETE', times: 1});
    await confirm.click();
    await expectDeleted(page, question);
  });

  test('an import that is still being deleted at the first look after a lost answer is deleted at the second', async ({
    page,
    freshAccount: _account,
  }) => {
    const {question, confirm, url} = await askToDelete(page);
    await loseReplies(page, url, {method: 'DELETE', arrives: false, times: 1});
    const answerLook = await holdRequests(page, importsUrl, {
      method: 'GET',
      serverFirst: true,
      times: 1,
    });
    try {
      await confirm.click();
      await expect.poll(() => answerLook.held.length).toBe(1);
      const deleted = await page.request.delete(url, {headers: APP_ORIGIN_HEADERS});
      expect(deleted.ok()).toBe(true);
    } finally {
      answerLook();
    }
    await expectDeleted(page, question);
  });

  test('an import still listed after its deletion got no answer is to be checked, and can be tried again', async ({
    page,
    freshAccount: _account,
  }) => {
    const {question, confirm, url} = await askToDelete(page);
    await loseReplies(page, url, {method: 'DELETE', arrives: false, times: 1});
    await confirm.click();
    await expect(question.getByText(UNCONFIRMED)).toBeVisible();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
    await question.getByRole('button', {name: 'Try again'}).click();
    await expectDeleted(page, question);
  });

  for (const {title, lose} of [
    {title: 'got no answer', lose: loseReplies},
    {
      title: 'was answered by a gateway error',
      lose: (page: Page, url: string, match: MockMatch) =>
        errorReply(page, url, {...match, status: 502}),
    },
  ])
    test(`an import whose deletion ${title} is to be checked when the list cannot be read`, async ({
      page,
      freshAccount: _account,
    }) => {
      const {question, confirm, url} = await askToDelete(page);
      await lose(page, url, {method: 'DELETE', times: 1});
      await rateLimited(page, importsUrl, {method: 'GET'});
      await confirm.click();
      await expect(question.getByText(UNCONFIRMED)).toBeVisible();
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
    });

  test('removing an import that is already gone says so and drops it from the list', async ({
    page,
    freshAccount: _account,
  }) => {
    const gone = await importStatements(page.request, [
      statement('current.xml', {entries: [shopping('2026-10-01')]}),
    ]);
    await page.goto('/settings/data');
    await importRows(page).first().click();
    await addDataPage(page)
      .showing('Statement imported')
      .getByRole('button', {name: 'Delete import'})
      .click();
    const confirm = addDataPage(page).showing('Delete this import?');
    await expect(confirm.getByRole('button', {name: 'Delete import'})).toBeEnabled();
    const removed = await page.request.delete(`${API_URL}/bank-imports/${gone.id}`, {
      headers: APP_ORIGIN_HEADERS,
    });
    expect(removed.ok()).toBe(true);
    await confirm.getByRole('button', {name: 'Delete import'}).click();

    const notFound = toasts(page).filter({hasText: "Couldn't find this import"});
    await expect(notFound).toContainText('It may already have been deleted.');
    expect(await countAfterToasts(page, notFound)).toBe(1);
    await expect(confirm).toBeHidden();
    await expect(importRows(page)).toHaveCount(0);
  });

  test("an import's summary opens the account it went to and closes, and Close returns to its row, also after a reload on a phone", async ({
    page,
    freshAccount: _account,
  }) => {
    await importStatements(page.request, [
      statement('card.xml', {iban: CARD_IBAN, entries: [shopping('2026-10-03')]}),
    ]);
    await page.goto('/settings/data');

    await importRows(page).click();
    const dialog = addDataPage(page).root;
    const account = dialog.getByRole('list', {name: 'Went to'}).getByRole('link');
    const [name] = (await account.innerText()).split('\n');
    await account.click();
    await expect(page).toHaveURL(/\/accounts\?accountId=[\w-]+$/);
    await expect(accountsPage(page).panel.getByRole('heading', {name})).toBeVisible();
    await expect(dialog).toBeHidden();
    await accountsPage(page).closePanel.click();
    await expect(addDataPage(page).heading('Statement imported')).toBeVisible();
    await expect(account).toBeFocused();

    await page.setViewportSize({width: 390, height: 844});
    await account.click();
    await expect(accountsPage(page).panel.getByRole('heading', {name})).toBeVisible();
    await page.reload();
    await accountsPage(page).closePanel.click();
    await expect(accountsPage(page).panel).toHaveCount(0);
    await expect(account).toBeFocused();
  });

  test("each import's summary opens with its own lists folded", async ({page, bankData}) => {
    await bankData({
      bankName: 'Example Bank',
      accounts: [
        {
          name: 'Example Holder',
          iban: EXAMPLE_IBAN,
          syncCoveredFrom: '2026-05-01',
          syncCoveredThrough: '2026-07-31',
        },
      ],
    });
    await importStatements(page.request, [
      statement('card.xml', {iban: CARD_IBAN, entries: [shopping('2026-10-03')]}),
    ]);
    await importStatements(page.request, [
      statement('june.xml', {
        opening: '100.00',
        closing: '50.00',
        entries: [
          {amount: '-5.00', day: '2026-06-02', info: 'Round-up', counterparty: 'Example Pocket'},
          {amount: '-30.00', day: '2026-06-03', info: 'Example Fee'},
          {amount: '-5.00', day: '2026-06-09', info: 'Round-up', counterparty: 'Example Pocket'},
          {amount: '-10.00', day: '2026-06-16', info: 'Top-up', counterparty: 'example pocket'},
        ],
      }),
    ]);
    await page.goto('/settings/data');
    const rows = importRows(page);
    const dialog = addDataPage(page).root;

    await rows.nth(0).click();
    await dialog.getByRole('button', {name: /^4 transactions not added/}).click();
    await expect(dialog).toContainText("so they weren't added");
    await addDataPage(page).leave();

    await rows.nth(1).click();
    await expect(dialog.getByRole('list', {name: 'Went to'})).toBeVisible();
    await expect(dialog.getByRole('button', {name: /transactions? not added/})).toHaveCount(0);
  });

  test('an open import closes once the list no longer has it, as after a removal in another tab', async ({
    page,
    freshAccount: _account,
  }) => {
    const {id} = await importStatements(page.request, [
      statement('card.xml', {iban: CARD_IBAN, entries: [shopping('2026-10-03')]}),
    ]);
    await page.clock.install();
    await page.goto('/settings/data');

    await importRows(page).filter({hasText: '1 file · 1 new'}).click();
    const summary = addDataPage(page).showing('Statement imported');
    await expect(summary).toBeVisible();
    const removed = await page.request.delete(`${API_URL}/bank-imports/${id}`, {
      headers: APP_ORIGIN_HEADERS,
    });
    expect(removed.ok()).toBe(true);
    await skipClock(page, '10:00');
    const reread = page.waitForResponse(
      (response) => new URL(response.url()).pathname === '/bank-imports',
    );
    await page.evaluate(() => window.dispatchEvent(new Event('visibilitychange')));
    await reread;
    await expect(summary).toBeHidden();
    await expect(importRows(page)).toHaveCount(0);
    const imports = page.getByRole('region', {name: 'Imports'});
    await expect(imports).toContainText('No imports yet');
    await settingsDialog(page).root.getByRole('button', {name: 'Add a statement'}).click();
    await expect(addDataPage(page).root).toBeVisible();
  });

  test("an account's panel lists only the imports that wrote to it, removable from their summary, with the next file to import", async ({
    page,
    freshAccount: _account,
  }) => {
    await importAs(
      page,
      'Example Card',
      statement('september.xml', {iban: CARD_IBAN, entries: [shopping('2026-09-30')]}),
    );
    await importStatements(page.request, [
      statement('october.xml', {
        iban: CARD_IBAN,
        opening: '322.50',
        closing: '310.00',
        entries: [shopping('2026-10-30')],
      }),
    ]);
    await importStatements(page.request, [
      statement('other.xml', {iban: OTHER_IBAN, entries: [shopping('2026-10-31')]}),
    ]);
    await page.goto('/accounts');

    const accounts = accountsPage(page);
    await accounts.account('Example Card').click();
    const panel = accounts.panel;
    await expect(panel.getByRole('heading', {name: 'Example Card'})).toBeVisible();
    await expect(accounts.edit('Balance')).toContainText('From your statement of 30 Oct');
    const imports = panel.getByRole('region', {name: 'Imports'});
    await expect(importRows(panel)).toHaveCount(2);
    await expect(imports.getByRole('button', {name: 'Add a newer statement'})).toBeVisible();

    await importRows(panel).first().click();
    await addDataPage(page).root.getByRole('button', {name: 'Delete import'}).click();
    await addDataPage(page)
      .showing('Delete this import?')
      .getByRole('button', {name: 'Delete import'})
      .click();
    await expect(page.getByText('Import deleted')).toBeVisible();
    await expect(importRows(panel)).toHaveCount(1);
    await expect(importRows(panel)).toContainText('1 file · 1 new');
    await expect(accounts.edit('Balance')).toContainText('Add balance');
  });

  const importWallet = (page: Page) =>
    importAs(
      page,
      'Example Wallet',
      statement('wallet.xml', {iban: CARD_IBAN, entries: [shopping('2026-10-29')]}),
    );

  async function importSavingsWithBalance(page: Page) {
    const savings = await importAs(
      page,
      'Example Savings',
      statement('savings.xml', {iban: OTHER_IBAN, entries: [shopping('2026-10-29')]}),
    );
    const url = `${API_URL}/bank-connections/${savings.connectionId}/accounts/${savings.accountId}/balance`;
    const enter = async (amount: string) => {
      const data = {amount} satisfies SetBankAccountBalanceRequest;
      const entered = await page.request.put(url, {data, headers: APP_ORIGIN_HEADERS});
      expect(entered.ok()).toBe(true);
    };
    await enter('-42.10');
    return {...savings, url, enter};
  }

  test("imported accounts show the balance they have, and a statement's details say it comes from that statement", async ({
    page,
    freshAccount: _account,
  }) => {
    await importWallet(page);
    await importSavingsWithBalance(page);
    await importAs(
      page,
      'Example Statement',
      statement('statement.xml', {
        iban: EXAMPLE_IBAN,
        opening: '322.50',
        closing: '310.00',
        entries: [shopping('2024-10-30')],
      }),
    );
    const accounts = accountsPage(page);
    await page.goto('/accounts');
    await expect(accounts.account('Example Wallet')).not.toContainText('€');
    await expect(accounts.account('Example Savings')).toContainText('-€42.10');
    await expect(accounts.account('Example Statement')).toContainText('€310.00');

    await accounts.account('Example Statement').click();
    await expect(accounts.panelBalance).toHaveText('€310.00');
    await expect(accounts.edit('Balance')).toHaveText('BalanceFrom your statement of 30 Oct 2024');
  });

  for (const {width, height} of [
    {width: 1280, height: 800},
    {width: 390, height: 844},
  ])
    test(`at ${width}px, a balance is added and changed in a step of the account's details, and leaving the step saves nothing`, async ({
      page,
      freshAccount: _account,
    }) => {
      await page.setViewportSize({width, height});
      const wallet = await importWallet(page);
      const saved: string[] = [];
      page.on('request', (request) => {
        if (request.method() === 'PUT' && request.url().endsWith('/balance'))
          saved.push((request.postDataJSON() as SetBankAccountBalanceRequest).amount);
      });
      const accounts = accountsPage(page);
      const {panel, balanceToday: field} = accounts;
      const balance = accounts.edit('Balance');
      const save = panel.getByRole('button', {name: 'Save balance'});
      await page.goto(`/accounts?accountId=${wallet.accountId}`);
      await expect(balance).toHaveText('BalanceNo balance yet · Add balance');
      await balance.click();
      await expect(
        panel.getByText('Earlier balances are worked out from your transactions.'),
      ).toBeVisible();
      await expect(save).toBeDisabled();
      await animationsSettled(panel);
      await expectCurrencyInside(field, 'EUR');
      await field.fill('99.505');
      await save.click();
      await expect(panel.getByRole('alert')).toContainText('Enter an amount');
      expect(saved).toEqual([]);
      await field.fill('99.5');
      await save.click();
      await expect(accounts.panelBalance).toHaveText('€99.50');
      await expect(balance).toHaveText(/^BalanceEntered \d{1,2}\s[A-Z][a-z]{2}$/);
      await expect(balance).toBeFocused();

      await balance.click();
      await expect(field).toHaveValue('99.50');
      await field.fill('12');
      await accounts.back.click();
      await expect(accounts.panelBalance).toHaveText('€99.50');
      await balance.click();
      await field.fill('-40.00');
      await field.press('Enter');
      await expect(accounts.panelBalance).toHaveText('-€40.00');
      expect(saved).toEqual(['99.5', '-40.00']);
    });

  async function changeBalance(
    page: Page,
    {arrives, amount, file}: {arrives: boolean; amount: string; file: Statement},
  ) {
    const {accountId} = await importAs(page, 'Example Card', statement('card.xml', file));
    await page.goto(`/accounts?accountId=${accountId}`);
    const accounts = accountsPage(page);
    const url = `${API_URL}/bank-connections/*/accounts/${accountId}/balance`;
    await loseReplies(page, url, {method: 'PUT', arrives, times: 1});
    await accounts.edit('Balance').click();
    await accounts.balanceToday.fill(amount);
    await accounts.balanceToday.press('Enter');
    return accounts;
  }

  test("a balance whose save never arrived is not taken for saved because a statement's older one is equal", async ({
    page,
    freshAccount: _account,
  }) => {
    const {balanceToday, edit, panelBalance} = await changeBalance(page, {
      arrives: false,
      amount: '310',
      file: {
        iban: CARD_IBAN,
        opening: '322.50',
        closing: '310.00',
        entries: [shopping('2026-10-30')],
      },
    });
    await expect(balanceToday).toHaveAccessibleDescription(UNCONFIRMED);
    await balanceToday.press('Enter');
    await expect(edit('Balance')).toContainText(/Entered \d/);
    await expect(panelBalance).toHaveText('€310.00');
  });

  test('a balance whose save got no answer is to be checked when transactions booked later change it', async ({
    page,
    freshAccount: _account,
  }) => {
    const later = format(addDays(new Date(), 2), 'yyyy-MM-dd');
    const {balanceToday, back, panelBalance} = await changeBalance(page, {
      arrives: true,
      amount: '100',
      file: {iban: CARD_IBAN, entries: [shopping(later)]},
    });
    await expect(balanceToday).toHaveAccessibleDescription(UNCONFIRMED);
    await back.click();
    await expect(panelBalance).toHaveText('€87.50');
  });

  test("a balance that replaces today's entry and is still being saved at the first look after a lost answer is found at the second", async ({
    page,
    freshAccount: _account,
  }) => {
    const {accountId, url, enter} = await importSavingsWithBalance(page);
    await page.goto(`/accounts?accountId=${accountId}`);
    const {balanceToday, edit, panelBalance} = accountsPage(page);
    await expect(panelBalance).toHaveText('-€42.10');
    await loseReplies(page, url, {method: 'PUT', arrives: false, times: 1});
    await edit('Balance').click();
    await balanceToday.fill('200');
    const answerLook = await holdRequests(page, `${API_URL}/bank-connections`, {
      method: 'GET',
      serverFirst: true,
      times: 1,
    });
    try {
      await balanceToday.press('Enter');
      await expect.poll(() => answerLook.held.length).toBe(1);
      await enter('200');
    } finally {
      answerLook();
    }
    await expect(edit('Balance')).toBeVisible();
    await expect(panelBalance).toHaveText('€200.00');
  });

  test('a name saved after its step was left leaves the step open now, and what is typed there, alone', async ({
    page,
    freshAccount: _account,
  }) => {
    const wallet = await importWallet(page);
    const release = await holdRequests(page, `${API_URL}/bank-connections/*/accounts/*`, {
      method: 'PATCH',
    });
    const reads = new Set<Request>();
    page.on('request', (request) => reads.add(request));
    const ended = (request: Request) => reads.delete(request);
    page.on('requestfinished', ended);
    page.on('requestfailed', ended);
    await page.goto(`/accounts?accountId=${wallet.accountId}`);
    const accounts = accountsPage(page);
    try {
      await accounts.edit('Name').click();
      await accounts.accountName.fill('Example Purse');
      await accounts.accountName.press('Enter');
      await expect.poll(() => release.held.length).toBe(1);
      await accounts.back.click();
      await accounts.edit('Balance').click();
      await accounts.balanceToday.fill('12.34');
    } finally {
      release();
    }
    await expect(accounts.account('Example Purse')).toBeVisible();
    await expect.poll(() => reads.size).toBe(0);
    await expect(accounts.balanceToday).toHaveValue('12.34');
    await accounts.balanceToday.press('Enter');
    await expect(accounts.panelBalance).toHaveText('€12.34');
  });

  test('shows imported-files accounts with no consent, sync or reconnecting', async ({
    page,
    bankData,
  }) => {
    await bankData({
      bankName: 'Example Bank',
      accounts: [{iban: EXAMPLE_IBAN, alias: 'Example Current'}],
    });
    const card = await importAs(
      page,
      'Example Card',
      statement('card.xml', {iban: CARD_IBAN, entries: [shopping('2026-10-30')]}),
    );
    await page.clock.setFixedTime(new Date('2026-11-05T12:00:00Z'));
    const refreshes: string[] = [];
    page.on('request', (request) => {
      if (request.url().endsWith('/refresh')) refreshes.push(request.url());
    });
    await page.goto('/accounts');

    const accounts = accountsPage(page);
    const bank = accounts.bank('Unknown bank');
    await expect(bank).toContainText('Imported');
    await expect(bank.getByRole('button', {name: /Reconnect|Add statement/})).toHaveCount(0);
    await expect(page.getByRole('button', {name: /needs? attention$/})).toHaveCount(0);

    await accounts.account('Example Card').click();
    const panel = accounts.panel;
    await expect(accounts.property('Status')).toHaveText('Up to 30 Oct');
    await expect(accounts.edit('Bank')).toHaveText('BankChoose a bank');
    await expect(
      panel
        .getByRole('region', {name: 'Imports'})
        .getByRole('button', {name: 'Add a newer statement'}),
    ).toBeVisible();
    await expect(panel.getByRole('term').filter({hasText: 'Access until'})).toHaveCount(0);
    await expect(page.getByRole('button', {name: 'Reconnect'})).toHaveCount(0);
    await expect(panel.getByRole('button', {name: 'Delete account'})).toBeVisible();
    expect(refreshes.filter((url) => url.includes(card.connectionId))).toEqual([]);
  });

  test("an account's Imports keeps its place while its transactions load and when they cannot be loaded", async ({
    page,
    freshAccount: _account,
  }) => {
    test.setTimeout(30_000);
    await importAs(
      page,
      'Example Card',
      statement('card.xml', {iban: CARD_IBAN, entries: [shopping('2026-10-14')]}),
    );
    const release = await holdRequests(page, /\/bank-transactions\?.*bankAccountIds/, {
      then: (route) => fulfillError(route, 500),
    });
    try {
      await page.goto('/accounts');
      const accounts = accountsPage(page);
      await accounts.account('Example Card').click();
      const imports = accounts.panel.getByRole('region', {name: 'Imports'});
      const transactions = accounts.panel.getByRole('region', {name: 'Transactions'});
      await expect(imports).toBeVisible();
      await expect(transactions.getByText('Loading transactions')).toBeAttached();
      await animationsSettled(accounts.panel);
      const distance = async () => (await boxOf(imports)).y - (await boxOf(transactions)).y;
      const loading = await distance();
      release();
      await expect(transactions.getByRole('alert')).toContainText("Couldn't load transactions", {
        timeout: 15_000,
      });
      expect(await distance()).toBe(loading);
    } finally {
      release();
    }
  });
});
