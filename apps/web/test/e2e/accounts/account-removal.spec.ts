import type {Page, Route} from '@playwright/test';
import type {TestBankAccountInput, UpdateBankAccountRequest} from '@wisp/contracts';
import {addDays, format, subMonths} from 'date-fns';

import {paid} from '../../data/home-bank-data.data';
import {API_URL, accountsPage, expect, home, settingsDialog, sidebar, test} from '../../fixtures';
import {
  errorReply,
  fulfillError,
  holdRequests,
  mockBankRefresh,
  rateLimited,
} from '../../utils/api-mocks';
import {reopenTab, watchConnections} from '../../utils/bank-refresh';
import {pauseInstalledClock} from '../../utils/clock';
import {
  animationsSettled,
  boxOf,
  expectOnPaper,
  expectTheme,
  storeTheme,
  wheelIntoView,
} from '../../utils/layout';
import {sent} from '../../utils/sent-requests';
import {
  EXAMPLE_IBAN,
  camt053,
  daysAgo,
  importStatements,
  statementFile,
} from '../../utils/statement-files';
import {countAfterToasts, swipeToastAway, toasts} from '../../utils/toasts';

const BANK = 'Example Bank';
const SYNC_IN_PROGRESS_REMOVAL =
  'Bank sync is in progress. Wait for it to finish before removing this connection.';
const REMOVAL_FAILED = "Couldn't delete the bank connection. Try again in a moment.";

const checking: TestBankAccountInput = {
  name: 'Example Checking',
  cashAccountType: 'CACC',
  maskedIdentifier: 'NL** **** **** 1234',
  balance: '1234.56',
};
const day = (date: Date) => format(date, 'yyyy-MM-dd');

const savings: TestBankAccountInput = {
  name: 'Example Savings',
  cashAccountType: 'SVGS',
  maskedIdentifier: 'NL** **** **** 5678',
  balance: '100.44',
};

async function failedRemovalOverPanel(page: Page, accountId: string) {
  const release = await holdRequests(page, `${API_URL}/bank-connections/*`, {
    method: 'DELETE',
    times: 1,
    then: (route: Route) => fulfillError(route, 500),
  });
  await page.goto(`/accounts?accountId=${accountId}`);
  const accounts = accountsPage(page);
  await animationsSettled(accounts.panel);
  await accounts.removeBank(BANK).tap();
  try {
    await accounts.confirmRemoval.tap();
    await expect.poll(() => release.held.length).toBe(1);
    await page.keyboard.press('Escape');
    await expect(accounts.removal).toBeHidden();
  } finally {
    release();
  }
  await expect(toasts(page)).toContainText("Couldn't remove the bank connection");
  return accounts;
}

async function openRemoval(page: Page, account: string) {
  const accounts = accountsPage(page);
  await accounts.account(account).click();
  await accounts.removeBank(BANK).click();
  await expect(accounts.confirmRemoval).toBeVisible();
  return accounts;
}

async function chooseDeleteEverything(page: Page) {
  const accounts = accountsPage(page);
  await accounts.removal.getByText('Delete everything', {exact: true}).click();
  await expect(accounts.removalChoice('Delete everything')).toBeChecked();
  await expect(accounts.confirmRemoval).toBeDisabled();
  await accounts.typedDelete.fill('DELETE');
}

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

test.beforeEach(async ({page}) => {
  await mockBankRefresh(page);
});

for (const {press, hasTouch, viewport, pressAt} of [
  {
    press: 'tap',
    hasTouch: true,
    viewport: {width: 390, height: 844},
    pressAt: (page: Page, x: number, y: number) => page.touchscreen.tap(x, y),
  },
  {
    press: 'click',
    hasTouch: false,
    viewport: {width: 1280, height: 800},
    pressAt: async (page: Page, x: number, y: number, clickCount: number) => {
      await page.mouse.move(x, y);
      await page.mouse.down({clickCount});
      await page.mouse.up({clickCount});
    },
  },
])
  test.describe(`by ${press}`, () => {
    test.use({hasTouch, viewport});

    test(`a double ${press} on Remove opens its question and leaves it open, and a later ${press} beside it closes it`, async ({
      page,
      bankData,
    }) => {
      await bankData({bankName: BANK, accounts: [checking]});
      await page.clock.install();
      await page.goto('/accounts');
      const accounts = accountsPage(page);
      await accounts.account('Example Checking').click();
      const remove = accounts.removeBank(BANK);
      await remove.click({trial: true});
      const {x, y, width, height} = await boxOf(remove);
      const pressIt = (clickCount: number) =>
        pressAt(page, x + width / 2, y + height / 2, clickCount);
      await pauseInstalledClock(page);
      await pressIt(1);
      await page.clock.runFor(150);
      await expect(accounts.removal).toBeVisible();
      await pressIt(2);
      await page.clock.runFor(1_000);
      await expect(accounts.removal).toBeVisible();
      await pressAt(page, 5, 5, 1);
      await page.clock.resume();
      await expect(accounts.removal).toBeHidden();
    });
  });

test.describe('removing a bank connection', () => {
  test('requires explicit confirmation before deleting a connected bank and its accounts', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 393, height: 852});
    const {connectionId} = await bankData({bankName: BANK, accounts: [checking, savings]});
    const removals = sent(page, 'DELETE', new RegExp(`^/bank-connections/${connectionId}$`));
    await page.goto('/accounts');
    await page.emulateMedia({reducedMotion: 'reduce'});

    const accounts = await openRemoval(page, 'Example Checking');
    await chooseDeleteEverything(page);
    await accounts.removal.getByRole('button', {name: 'Cancel'}).click();
    await expect(accounts.removal).toHaveCount(0);
    await accounts.removeBank(BANK).click();
    await expect(accounts.removal.getByRole('heading', {name: `Remove ${BANK}?`})).toBeVisible();
    await expect(accounts.removalChoice('Keep accounts and history')).toBeChecked();
    await expect(accounts.confirmRemoval).toHaveAccessibleName('Remove connection');
    expect(removals).toEqual([]);

    await chooseDeleteEverything(page);
    await expect(
      accounts.removal.getByText(
        "Deletes the 2 accounts and their transactions. This can't be undone.",
      ),
    ).toBeVisible();
    await expect(accounts.confirmRemoval).toHaveAccessibleName('Delete everything');
    await expect(accounts.confirmRemoval).toBeEnabled();
    const releaseReads = await holdRequests(page, `${API_URL}/bank-imports`, {method: 'GET'});
    try {
      await accounts.confirmRemoval.click();
      await expect.poll(() => releaseReads.held.length).toBe(1);
      await expect(page.getByText('Bank connection deleted', {exact: true})).toBeVisible();
      expect(removals).toEqual([{confirmation: 'DELETE'}]);
      await expect(accounts.removal).toHaveCount(0);
      await expect(page).toHaveURL(/\/accounts$/);
      await expect(accounts.panel).toHaveCount(0);
    } finally {
      releaseReads();
    }
    await expect(accounts.accounts).toHaveCount(0);
  });

  test('removes a connected bank from its account panel and keeps its accounts and history as imported files', async ({
    page,
    bankData,
  }) => {
    const {connectionId} = await bankData({bankName: BANK, accounts: [checking, savings]});
    const removals = sent(page, 'DELETE', new RegExp(`^/bank-connections/${connectionId}$`));
    await page.goto('/accounts');

    const accounts = accountsPage(page);
    await accounts.account('Example Checking').click();
    await expect(accounts.property('Access until')).toContainText('1 Jan 2030');
    await accounts.removeBank(BANK).click();
    await expect(accounts.removalChoice('Keep accounts and history')).toBeChecked();
    await expect(
      accounts.removal.getByText(
        'Syncing stops. Your 2 accounts and their transactions stay, and you can add statement files.',
      ),
    ).toBeVisible();
    await expect(accounts.confirmRemoval).toHaveAccessibleName('Remove connection');
    const releaseReads = await holdRequests(page, `${API_URL}/bank-imports`, {method: 'GET'});
    try {
      await accounts.confirmRemoval.click();
      await expect(accounts.property('Status')).toContainText('Imported');
      expect(releaseReads.held).toHaveLength(1);
      await expect(accounts.removal).toHaveCount(0);
    } finally {
      releaseReads();
    }

    await expect(page.getByText('Bank connection removed', {exact: true})).toBeVisible();
    expect(removals).toEqual([{keepAccounts: true}]);
    await expect(page).toHaveURL(/\/accounts\?accountId=/);
    await expect(accounts.panel.getByRole('button', {name: 'Delete account'})).toBeVisible();
    await expect(
      accounts.bank(BANK).getByRole('button', {name: /^Example Checking/}),
    ).toBeVisible();
    await expect(accounts.bank(BANK).getByRole('listitem')).toHaveCount(2);
  });

  test('a bank can be removed only once its accounts are counted, and a failed count is tried again in the question', async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: BANK, accounts: [checking, savings]});
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    await accounts.account('Example Checking').click();
    const confirm = accounts.removal.getByRole('button', {name: 'Remove connection'});
    const url = `${API_URL}/bank-connections`;
    const release = await holdRequests(page, url, {
      method: 'GET',
      then: (route) => fulfillError(route, 500),
    });
    try {
      await accounts.removeBank(BANK).click();
      await expect(accounts.removal).toContainText('Your … accounts and their transactions stay');
      await expect(confirm).toBeDisabled();
    } finally {
      release();
    }
    await expect(accounts.removal).toContainText("Couldn't load your accounts");
    await expect(confirm).toBeDisabled();
    await page.unroute(url);
    await accounts.removal.getByRole('button', {name: 'Try again'}).click();
    await expect(accounts.removal).toContainText('Your 2 accounts and their transactions stay');
    await expect(confirm).toBeEnabled();
  });

  test('a bank deleted while another step of its account is open closes the account', async ({
    page,
    bankData,
  }) => {
    const {connectionId} = await bankData({bankName: BANK, accounts: [checking, savings]});
    const release = await holdRequests(page, `${API_URL}/bank-connections/${connectionId}`, {
      method: 'DELETE',
    });
    await page.goto('/accounts');
    const accounts = await openRemoval(page, 'Example Checking');
    await chooseDeleteEverything(page);
    try {
      await accounts.confirmRemoval.click();
      await expect.poll(() => release.held.length).toBe(1);
      await page.keyboard.press('Escape');
      await expect(accounts.removal).toBeHidden();
      await accounts.edit('Name').click();
      await expect(accounts.accountName).toBeVisible();
    } finally {
      release();
    }
    await expect(page.getByText('Bank connection deleted', {exact: true})).toBeVisible();
    await expect(accounts.panel).toHaveCount(0);
    await expect(page).toHaveURL(/\/accounts$/);
  });

  test('a removal opened again from another account of the bank closes that account’s details once it is done', async ({
    page,
    bankData,
  }) => {
    const {connectionId} = await bankData({bankName: BANK, accounts: [checking, savings]});
    const release = await holdRequests(page, `${API_URL}/bank-connections/${connectionId}`, {
      method: 'DELETE',
    });
    await page.goto('/accounts');
    const accounts = await openRemoval(page, 'Example Checking');
    await chooseDeleteEverything(page);
    try {
      await accounts.confirmRemoval.click();
      await expect.poll(() => release.held.length).toBe(1);
      await page.keyboard.press('Escape');
      await expect(accounts.removal).toBeHidden();
      await openRemoval(page, 'Example Savings');
      await expect(accounts.confirmRemoval).toHaveAccessibleName('Deleting…');
    } finally {
      release();
    }
    await expect(accounts.removal).toHaveCount(0);
    await expect(accounts.panel).toHaveCount(0);
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(accounts.accounts).toHaveCount(0);
  });

  for (const {choice, label, left, choose} of [
    {
      choice: 'Delete everything',
      label: 'without',
      left: 0,
      choose: chooseDeleteEverything,
    },
    {
      choice: 'Keep accounts and history',
      label: 'with',
      left: 1,
      choose: (page: Page) =>
        accountsPage(page).removal.getByText('Keep accounts and history', {exact: true}).click(),
    },
  ])
    for (const seen of ['Home', 'Transactions', 'Trends', 'Data'] as const)
      test(`${seen}, seen before, shows without a reload everything ${label} the bank’s accounts after it is removed with ${choice}`, async ({
        page,
        bankData,
      }) => {
        const paidMonthly = (name: string, dueIn: number) => [
          ...[1, 2, 3, 4, 5].map((months) =>
            paid(day(subMonths(addDays(new Date(), dueIn), months)), '-15.00', name, 'SERVICES'),
          ),
          paid(day(new Date()), '-9.00', `${name} Extra`, 'SERVICES'),
        ];
        const upToDate = {transactionsFetchedThrough: day(new Date())};
        await bankData({
          bankName: BANK,
          accounts: [
            {
              ...checking,
              ...upToDate,
              iban: EXAMPLE_IBAN,
              transactions: paidMonthly('Example Phone', 2),
            },
          ],
        });
        await bankData({
          bankName: 'Example Second Bank',
          accounts: [{...savings, ...upToDate, transactions: paidMonthly('Example Gym', 3)}],
        });
        await importStatements(page.request, [
          statementFile(
            'example.xml',
            camt053({entries: [{amount: '-4.00', day: daysAgo(9), info: 'Example Import'}]}),
          ),
        ]);
        const main = page.getByRole('main');
        const go = (name: string) => sidebar(page).item(name).click();
        const {open, shown, others, gone, leave} = {
          Home: {
            open: () => go('Home'),
            shown: home(page).section('Coming up').getByRole('listitem'),
            gone: 'Example Phone',
            others: ['Example Gym'],
            leave: () => go('Accounts'),
          },
          Transactions: {
            open: () => go('Transactions'),
            shown: main.getByRole('listitem'),
            gone: 'Example Phone Extra',
            others: ['Example Gym Extra'],
            leave: () => go('Accounts'),
          },
          Trends: {
            open: async () => {
              await go('Trends');
              await main.getByRole('link', {name: /^Services \d/}).click();
            },
            shown: page.getByRole('region', {name: 'Top merchants'}).getByRole('listitem'),
            gone: 'Example Phone Extra',
            others: ['Example Gym Extra'],
            leave: () => go('Accounts'),
          },
          Data: {
            open: async () => {
              await settingsDialog(page).open();
              await settingsDialog(page).section('Data').click();
            },
            shown: page.getByRole('region', {name: 'Imports'}).getByRole('listitem'),
            gone: 'Example Checking',
            others: [],
            leave: async () => {
              await settingsDialog(page).close.click();
              await go('Accounts');
            },
          },
        }[seen];
        await page.goto('/');
        await open();
        for (const name of [gone, ...others])
          await expect(shown.filter({hasText: name})).toHaveCount(1);
        await leave();
        const accounts = await openRemoval(page, 'Example Checking');
        await choose(page);
        await accounts.confirmRemoval.click();
        await expect(accounts.removal).toHaveCount(0);
        await open();
        for (const name of others) await expect(shown.filter({hasText: name})).toHaveCount(1);
        await expect(shown.filter({hasText: gone})).toHaveCount(left);
      });

  test('removes a bank connection after failed attempts: in the open dialog, rate-limited, and after closing', async ({
    page,
    bankData,
  }) => {
    const {connectionId} = await bankData({bankName: BANK, accounts: [checking, savings]});
    const connectionUrl = `${API_URL}/bank-connections/${connectionId}`;
    const heldThenFailed = {
      method: 'DELETE',
      times: 1,
      then: (route: Route) => fulfillError(route, 500),
    };
    const releaseFourth = await holdRequests(page, connectionUrl, heldThenFailed);
    const releaseThird = await holdRequests(page, connectionUrl, heldThenFailed);
    await rateLimited(page, connectionUrl, {method: 'DELETE', times: 1});
    await errorReply(page, connectionUrl, {
      method: 'DELETE',
      times: 1,
      body: {statusCode: 500, message: 'Internal server error'},
    });

    await page.goto('/accounts');
    const accounts = await openRemoval(page, 'Example Checking');
    const reopen = async () => {
      await accounts.removeBank(BANK).click();
      await chooseDeleteEverything(page);
    };
    await chooseDeleteEverything(page);
    const confirm = accounts.confirmRemoval;
    const failed = page.getByText(REMOVAL_FAILED);
    await confirm.click();
    await expect(accounts.removal.getByRole('alert')).toHaveText(REMOVAL_FAILED);
    expect(await countAfterToasts(page, failed)).toBe(1);
    expect(await countAfterToasts(page, toasts(page))).toBe(0);

    await confirm.click();
    const tooManyRequests = page.getByText('Too many requests', {exact: true});
    await expect(tooManyRequests).toBeVisible();
    expect(await countAfterToasts(page, tooManyRequests)).toBe(1);
    await expect(failed).toHaveCount(0);
    await expect(accounts.removal).toBeVisible();

    try {
      await confirm.click();
      await expect.poll(() => releaseThird.held.length).toBe(1);
      await page.keyboard.press('Escape');
      await expect(accounts.removal).toBeHidden();
    } finally {
      releaseThird();
    }
    const failedToast = toasts(page).filter({hasText: "Couldn't delete the bank connection"});
    await expect(failedToast).toHaveText(
      "Couldn't delete the bank connectionTry again in a moment.",
    );
    expect(await countAfterToasts(page, failedToast)).toBe(1);

    const secondFailure = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/bank-connections/${connectionId}`) &&
        response.request().method() === 'DELETE',
    );
    try {
      await reopen();
      await confirm.click();
      await expect.poll(() => releaseFourth.held.length).toBe(1);
      await page.keyboard.press('Escape');
      await expect(accounts.removal).toBeHidden();
    } finally {
      releaseFourth();
    }
    await secondFailure;
    expect(await countAfterToasts(page, failedToast)).toBe(1);

    await reopen();
    await expect(accounts.removal.getByRole('alert')).toBeEmpty();
    await confirm.click();
    await expect(page.getByText('Bank connection deleted', {exact: true})).toBeVisible();
    await expect(accounts.removal).toBeHidden();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(accounts.accounts).toHaveCount(0);
  });

  test('explains a bank sync that starts while the removal dialog is open', async ({
    page,
    bankData,
  }) => {
    await bankData({bankName: BANK, accounts: [checking]});
    const connections = await watchConnections(page);
    await page.goto('/accounts');
    const accounts = await openRemoval(page, 'Example Checking');
    await chooseDeleteEverything(page);
    await expect(accounts.confirmRemoval).toBeEnabled();
    connections.change = () => ({syncStatus: 'RUNNING'});
    await reopenTab(page);
    await expect(accounts.confirmRemoval).toBeDisabled();
    await expect(accounts.removal.getByText(SYNC_IN_PROGRESS_REMOVAL, {exact: true})).toBeVisible();
  });

  for (const syncStatus of ['QUEUED', 'RUNNING'] as const) {
    test(`blocks removal and explains why while bank sync is ${syncStatus}`, async ({
      page,
      bankData,
    }) => {
      const {connectionId} = await bankData({bankName: BANK, syncStatus, accounts: [checking]});
      const removals = sent(page, 'DELETE', new RegExp(`^/bank-connections/${connectionId}$`));
      await page.goto('/accounts');
      const accounts = await openRemoval(page, 'Example Checking');
      await expect(accounts.removal.getByRole('status')).toHaveText(SYNC_IN_PROGRESS_REMOVAL);
      await chooseDeleteEverything(page);
      await expect(accounts.confirmRemoval).toBeDisabled();
      await accounts.removal
        .locator('form')
        .evaluate((form: HTMLFormElement) => form.requestSubmit());
      await expect(accounts.removal).toBeVisible();
      expect(removals).toEqual([]);
    });
  }

  test.describe('on a touch phone', () => {
    test.use({hasTouch: true, isMobile: true, viewport: {width: 390, height: 844}});

    test('after a message is swiped away over the drawer, a press by keyboard leaves the drawer open', async ({
      page,
      bankData,
      browserName,
    }) => {
      test.skip(browserName !== 'chromium', "needs Chromium's touch input");
      const {bankAccounts} = await bankData({bankName: BANK, accounts: [checking]});
      const {panel, hideSwitch} = await failedRemovalOverPanel(page, bankAccounts[0].id);
      await swipeToastAway(page);

      await hideSwitch.press('Enter');
      await expect(hideSwitch).toBeChecked();
      await expect(panel).toBeVisible();
    });

    test('Escape in a message over the drawer closes the message and leaves the drawer open', async ({
      page,
      bankData,
    }) => {
      const {bankAccounts} = await bankData({bankName: BANK, accounts: [checking]});
      const {panel, hideSwitch} = await failedRemovalOverPanel(page, bankAccounts[0].id);
      await toasts(page).getByRole('button', {name: 'Close'}).press('Escape');
      await expect(toasts(page)).toBeHidden();
      await animationsSettled(panel);
      await expect(panel).toBeVisible();
      await expect(hideSwitch).toBeEnabled();
    });

    test('explains blocked removal in the drawer', async ({page, bankData}) => {
      const {bankAccounts} = await bankData({
        bankName: BANK,
        syncStatus: 'RUNNING',
        accounts: [checking],
      });
      const accountId = bankAccounts[0].id;
      await storeTheme(page, 'light');
      await page.goto(`/accounts?accountId=${accountId}`);
      await expectTheme(page, 'light');
      await expect(page).toHaveURL(new RegExp(`/accounts\\?accountId=${accountId}$`));
      const accounts = accountsPage(page);
      await animationsSettled(accounts.panel);
      await expectOnPaper(accounts.panel);
      await storeTheme(page, 'dark');
      await page.reload();
      await expectTheme(page, 'dark');
      await animationsSettled(accounts.panel);
      await expectOnPaper(accounts.panel);
      await accounts.removeBank(BANK).tap();
      const reason = accounts.removal.getByRole('status');
      await expect(reason).toHaveText(SYNC_IN_PROGRESS_REMOVAL);
      const box = await boxOf(reason);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      await expect(accounts.confirmRemoval).toBeDisabled();
    });
  });
});

test('renames an account in a step of its details: leaving the step saves nothing, a failed save keeps what was typed, and an empty name brings back the one from the bank', async ({
  page,
  bankData,
}) => {
  await bankData({bankName: BANK, accounts: [checking, savings]});
  const updates = sent(page, 'PATCH', /^\/bank-connections\/[^/]+\/accounts\/[^/]+$/);
  await errorReply(page, `${API_URL}/bank-connections/*/accounts/*`, {
    method: 'PATCH',
    times: 1,
    body: {statusCode: 500, message: 'Internal server error'},
  });
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  await accounts.account('Example Savings').click();
  const {panel, accountName} = accounts;
  const save = panel.getByRole('button', {name: 'Save name'});
  await accounts.edit('Name').click();
  await expect(panel.getByRole('heading', {name: 'Name', exact: true})).toBeFocused();
  await expect(accountName).toHaveValue('Example Savings');
  await expect(save).toBeDisabled();
  await accountName.fill('Something else');
  await accountName.press('Escape');
  await expect(accounts.edit('Name')).toHaveText('NameExample Savings');
  await expect(accounts.edit('Name')).toBeFocused();
  expect(updates).toEqual([]);

  await accounts.edit('Name').click();
  await accountName.fill('  Holiday savings ');
  await accountName.press('Enter');
  await expect(panel.getByRole('alert')).toHaveText("Couldn't rename the account. Try again.");
  await expect(accountName).toHaveValue('  Holiday savings ');
  const releaseSave = await holdRequests(page, `${API_URL}/bank-connections/*/accounts/*`, {
    method: 'PATCH',
  });
  try {
    await panel.getByRole('button', {name: 'Try again'}).click();
    await expect(panel.getByRole('button', {name: 'Saving…'})).toBeVisible();
  } finally {
    releaseSave();
  }
  await expect(accounts.panelName('Holiday savings')).toBeVisible();
  await expect(accounts.account('Holiday savings')).toBeVisible();

  await accounts.edit('Name').click();
  await accountName.fill('');
  await save.click();
  await expect(accounts.panelName('Example Savings')).toBeVisible();
  expect(updates).toEqual([
    {alias: 'Holiday savings'},
    {alias: 'Holiday savings'},
    {alias: null},
  ] satisfies UpdateBankAccountRequest[]);
});

test('a name half typed stays when the window crosses 1000px, both ways', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({bankName: BANK, accounts: [checking]});
  await page.setViewportSize({width: 1280, height: 800});
  await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
  const {panel, edit, accountName} = accountsPage(page);
  await edit('Name').click();
  await accountName.fill('Half typed');
  for (const width of [900, 1280]) {
    await page.setViewportSize({width, height: 800});
    await expect(panel).toHaveRole(width < 1000 ? 'dialog' : 'complementary');
    await expect(accountName).toHaveValue('Half typed');
    await expect(panel.getByRole('button', {name: 'Save name'})).toBeEnabled();
  }
});

test('hides an account from its panel with the total dropping, lists it under Hidden accounts, and shows it again', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({
    bankName: BANK,
    accounts: [checking, {...savings, alias: 'Holiday savings'}],
  });
  const updates = sent(page, 'PATCH', /^\/bank-connections\/[^/]+\/accounts\/[^/]+$/);
  await page.goto(`/accounts?accountId=${bankAccounts[1].id}`);
  const accounts = accountsPage(page);
  const {panel} = accounts;
  await expect(panel.getByRole('heading', {name: 'Holiday savings'})).toBeVisible();
  await expect(accounts.totalFigure).toHaveText('€1,335.00');

  await expect(accounts.hideSwitch).not.toBeChecked();
  await errorReply(page, `${API_URL}/bank-connections/*/accounts/*`, {method: 'PATCH', times: 1});
  await accounts.hideSwitch.click();
  await expect(panel.getByRole('alert')).toHaveText("Couldn't hide it. Try again.");
  await expect(accounts.hideSwitch).not.toBeChecked();
  await expect(accounts.hideSwitch).toBeFocused();
  await accounts.hideSwitch.click();
  await expect(accounts.hideSwitch).toBeChecked();
  await expect(panel.getByRole('alert')).toBeEmpty();
  expect(updates).toEqual([
    {isHidden: true},
    {isHidden: true},
  ] satisfies UpdateBankAccountRequest[]);
  await expect(accounts.totalFigure).toHaveText('€1,234.56');
  await expect(accounts.hiddenList.getByRole('button', {name: /^Holiday savings/})).toBeVisible();
  await expect(accounts.account('Holiday savings')).toHaveCount(1);

  await accounts.hideSwitch.click();
  await expect(accounts.hideSwitch).not.toBeChecked();
  await expect(accounts.hiddenAccounts).toHaveCount(0);
  await expect(accounts.totalFigure).toHaveText('€1,335.00');
  expect(updates[updates.length - 1]).toEqual({isHidden: false});
});

test('the switch that hides an account keeps what is below it in place while offline and while saving', async ({
  page,
  context,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  const {bankAccounts} = await bankData({bankName: BANK, accounts: [checking, savings]});
  await page.goto(`/accounts?accountId=${bankAccounts[1].id}`);
  const accounts = accountsPage(page);
  const {panel} = accounts;
  await expect(panel.getByText('No transactions yet', {exact: true})).toBeVisible();
  await wheelIntoView(page, accounts.hideSwitch);
  await animationsSettled(panel);
  const below = panel.getByRole('button', {name: `Remove ${BANK}`});
  const fromSwitch = async () => (await boxOf(below)).y - (await boxOf(accounts.hideSwitch)).y;
  const distance = await fromSwitch();
  await context.setOffline(true);
  await expect(accounts.hideSwitch).toHaveAccessibleDescription(/Connect to save/);
  expect(await fromSwitch()).toBeCloseTo(distance, 1);
  await context.setOffline(false);
  await expect(accounts.hideSwitch).toBeEnabled();
  const release = await holdRequests(page, `${API_URL}/bank-connections/*/accounts/*`, {
    method: 'PATCH',
    times: 1,
  });
  try {
    await accounts.hideSwitch.click();
    await expect(accounts.hideSwitch).toHaveAccessibleDescription('Saving…');
    expect(await fromSwitch()).toBeCloseTo(distance, 1);
  } finally {
    release();
  }
  await expect(accounts.hideSwitch).toBeChecked();
  expect(await fromSwitch()).toBeCloseTo(distance, 1);
});

test('a hidden account opens under Hidden accounts, and closing it focuses its row, or the list it is in once that is folded', async ({
  page,
  bankData,
}) => {
  const {bankAccounts} = await bankData({
    bankName: BANK,
    accounts: [checking, {...savings, hidden: true}],
  });
  await page.goto(`/accounts?accountId=${bankAccounts[1].id}`);
  const accounts = accountsPage(page);
  const {panel} = accounts;
  const hiddenRow = accounts.hiddenList.getByRole('button', {name: /^Example Savings/});
  await expect(panel.getByRole('heading', {name: 'Example Savings'})).toBeVisible();
  await expect(hiddenRow).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(panel).toHaveCount(0);
  await expect(hiddenRow).toBeFocused();

  await hiddenRow.click();
  await expect(page).toHaveURL(/\/accounts\?accountId=/);
  await expect(panel.locator('[data-layer=panel]')).toHaveCSS('transition-property', /opacity/);
  await accounts.hiddenAccounts.click();
  await expect(hiddenRow).toHaveCount(0);
  await accounts.closePanel.click();
  await expect(panel).toHaveCount(0);
  await expect(accounts.hiddenAccounts).toBeFocused();
});

test('closing an account that was hidden from its details focuses the row now in its old place without moving the page, and after Forward the folded list it is in', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 1440, height: 600});
  const names = Array.from(
    {length: 12},
    (_, index) => `Example ${String.fromCharCode(65 + index)}`,
  );
  await bankData({bankName: BANK, accounts: names.map((name) => ({...checking, name}))});
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  await wheelIntoView(page, accounts.account(names[0]));
  await accounts.account(names[0]).click();
  await accounts.hideSwitch.click();
  await expect(accounts.hiddenList.getByRole('listitem')).toHaveCount(1);
  const next = accounts.account(names[1]);
  await animationsSettled(accounts.main);
  const {y} = await boxOf(next);
  await accounts.closePanel.click();
  await expect(accounts.panel).toHaveCount(0);
  await expect(next).toBeFocused();
  await expect(next).toBeInViewport({ratio: 1});
  expect(Math.abs((await boxOf(next)).y - y)).toBeLessThan(1);

  await page.goForward();
  await expect(accounts.panel.getByRole('heading', {name: names[0]})).toBeVisible();
  await expect(accounts.hiddenList).toBeVisible();
  await accounts.hiddenAccounts.click();
  await expect(accounts.hiddenList).toHaveCount(0);
  await accounts.closePanel.click();
  await expect(accounts.hiddenAccounts).toBeFocused();
});
