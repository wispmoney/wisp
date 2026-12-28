import type {Page, Request, Route} from '@playwright/test';
import type {BankConnection, TestBankAccountInput, UpdateBankAccountRequest} from '@wisp/contracts';
import {addDays, format, subMonths} from 'date-fns';

import {paid} from '../../data/home-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  expect,
  home,
  settingsDialog,
  sidebar,
  test,
} from '../../fixtures';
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
  layoutShifts,
  storeTheme,
  wheelIntoView,
} from '../../utils/layout';
import {
  EXAMPLE_IBAN,
  OTHER_IBAN,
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

function sent(page: Page, method: string, path: RegExp) {
  const bodies: unknown[] = [];
  page.on('request', (request: Request) => {
    const url = new URL(request.url());
    if (url.origin === API_URL && request.method() === method && path.test(url.pathname))
      bodies.push(request.postDataJSON());
  });
  return bodies;
}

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
    await accounts.confirmRemoval.click();

    await expect(page.getByText('Bank connection deleted', {exact: true})).toBeVisible();
    expect(removals).toEqual([{confirmation: 'DELETE'}]);
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(accounts.panel).toHaveCount(0);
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
    await accounts.confirmRemoval.click();

    await expect(page.getByText('Bank connection removed', {exact: true})).toBeVisible();
    expect(removals).toEqual([{keepAccounts: true}]);
    await expect(page).toHaveURL(/\/accounts\?accountId=/);
    await expect(accounts.property('Status')).toContainText('Imported');
    await expect(accounts.panel.getByRole('button', {name: 'Delete account'})).toBeVisible();
    await expect(
      accounts.bank(BANK).getByRole('button', {name: /^Example Checking/}),
    ).toBeVisible();
    await expect(accounts.bank(BANK).getByRole('listitem')).toHaveCount(2);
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
  const connections = (await (
    await page.request.get(`${API_URL}/bank-connections`)
  ).json()) as BankConnection[];
  const files = connections.find(({provider}) => provider === 'file')!;
  const cardId = files.bankAccounts.find(({name}) => name === 'NL91 ABNA 0417 1643 00')!.id;
  const named = await page.request.patch(
    `${API_URL}/bank-connections/${files.id}/accounts/${cardId}`,
    {data: {alias: 'Example Card'} satisfies UpdateBankAccountRequest, headers: APP_ORIGIN_HEADERS},
  );
  expect(named.ok()).toBe(true);
  await page.goto('/accounts');
  const accounts = accountsPage(page);
  await expect(accounts.accounts).toHaveCount(2);
  await accounts.account('Example Card').click();
  await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
  return {accounts, cardId, dialog: page.getByRole('alertdialog', {name: 'Delete Example Card?'})};
}

const accountRemovals = (page: Page) =>
  sent(page, 'DELETE', /^\/bank-connections\/[^/]+\/accounts\/[^/]+$/);

test('the question before deleting an imported account names what goes, and hides it instead', async ({
  page,
  freshAccount: _account,
}) => {
  const removals = accountRemovals(page);
  const {accounts, dialog} = await importedCard(page);
  await expect(dialog.getByRole('term')).toHaveText(['The account', 'Transactions', 'Imports']);
  await expect(dialog.getByRole('definition')).toHaveText(['Example Card', '3', '1']);
  const effect = await boxOf(dialog.getByText("This can't be undone."));
  const facts = await boxOf(dialog.getByRole('term').first());
  expect(effect.y + effect.height).toBeLessThanOrEqual(facts.y);
  await dialog.getByRole('button', {name: 'Hide it instead'}).click();
  await expect(dialog).toHaveCount(0);
  await expect(accounts.hideSwitch).toBeChecked();
  await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
  await expect(dialog.getByRole('button', {name: 'Hide it instead'})).toBeDisabled();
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
  const {accounts, cardId, dialog} = await importedCard(page);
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
  await expect(failure).toContainText("Couldn't delete Example Card");
  const line = await boxOf(failure);
  expect(line.y + line.height).toBeLessThanOrEqual(before.y);
  expect(layoutShifts(before, await boxOf(confirm))).toEqual([]);
  await expect(typedDelete).toHaveValue(' DELETE ');
  await expect(page).toHaveURL(new RegExp(`/accounts\\?accountId=${cardId}$`));
  await dialog.getByRole('button', {name: 'Cancel'}).click();
  await accounts.panel.getByRole('button', {name: 'Delete account'}).click();
  await expect(typedDelete).toHaveValue('');
  await typedDelete.fill('DELETE');
  await confirm.click();

  await expect(page.getByText('Example Card deleted with its 3 transactions')).toBeVisible();
  expect(removals).toEqual([{confirmation: 'DELETE'}, {confirmation: 'DELETE'}]);
  await expect(page).toHaveURL(/\/accounts$/);
  await expect(accounts.panel).toHaveCount(0);
  await expect(accounts.accounts).toHaveCount(1);
});
