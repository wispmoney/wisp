import type {Page, Route} from '@playwright/test';
import type {
  BankConnection,
  BankConnectionAspsp,
  ImportReminderList,
  ImportReminderUnsubscribe,
  ImportReminderUpdate,
  TestBankDataRequest,
  TestBankDataResponse,
  UpdateBankAccountRequest,
} from '@wisp/contracts';

import {toCategorize} from '../../data/home-bank-data.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  addDataPage,
  expect,
  test,
  toDo,
} from '../../fixtures';
import {expectSaidOnce, failureAtButton} from '../../utils/access-pages';
import {expectAccessible} from '../../utils/accessibility';
import {
  errorReply,
  fulfillError,
  fulfillJson,
  holdRequests,
  mockApi,
  rateLimited,
  stackSetting,
} from '../../utils/api-mocks';
import {mockReminders, reminder} from '../../utils/import-reminders';
import {
  animationsSettled,
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
  watchPlaces,
} from '../../utils/layout';
import {withPushKey} from '../../utils/push-device';
import {refocus} from '../../utils/saved-data';
import {countAfterToasts, toasts} from '../../utils/toasts';

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();

const STATEMENT_FILES: TestBankDataRequest = {
  statementFiles: true,
  accounts: [
    {name: 'Example Card', importedAt: daysAgo(40)},
    {name: 'Example Savings', importedAt: daysAgo(36)},
    {name: 'Example Joint Account', importedAt: daysAgo(3)},
  ],
};

const statementFiles = (bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>) =>
  bankData(STATEMENT_FILES).then(({bankAccounts}) => bankAccounts.map(({id}) => id));

const REMINDER = `${API_URL}/import-reminders/*`;

function recordSaves(page: Page) {
  const saves: (ImportReminderUpdate & {id: string})[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (request.method() !== 'PUT' || !/^\/import-reminders\/[^/]+$/.test(url.pathname)) return;
    const {day} = request.postDataJSON() as ImportReminderUpdate;
    saves.push({id: url.pathname.split('/').pop()!, day});
  });
  return saves;
}

const storedReminders = async (page: Page) =>
  ((await (await page.request.get(`${API_URL}/import-reminders`)).json()) as ImportReminderList)
    .reminders;

async function expectNextEmail(page: Page, name: string, id: string, day: number, status: string) {
  await expect(reminderSwitch(page, name)).toHaveAccessibleDescription(/^Next email on /);
  const {nextEmailDate} = (await storedReminders(page)).find((one) => one.bankAccountId === id)!;
  expect(nextEmailDate).toMatch(new RegExp(`-${String(day).padStart(2, '0')}$`));
  const date = new Intl.DateTimeFormat('en-GB', {
    day: 'numeric',
    month: 'long',
    timeZone: 'UTC',
  }).format(new Date(nextEmailDate!));
  await expect(reminderSwitch(page, name)).toHaveAccessibleDescription(
    `Next email on ${date} · ${status}`,
  );
}

const reminderSwitch = (page: Page, name: string) =>
  page.getByRole('region', {name: 'Emails'}).getByRole('switch', {name});
const sendOn = (page: Page) => page.getByRole('region', {name: 'Emails'}).getByRole('button');

async function pickDay(page: Page, name: string) {
  await sendOn(page).click();
  const days = page.getByRole('dialog', {name: 'Day of the month'});
  await days.getByRole('radio', {name, exact: true}).click();
}

test.use({timezoneId: 'Europe/Amsterdam'});

test('with file import switched off, Try again in To do reads only what failed', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [{transactions: [toCategorize('2026-08-24', '-12.40', 'Example Shop')]}],
  });
  await errorReply(page, '**/bank-imports', {status: 404});
  await rateLimited(page, '**/bank-transactions/review-counts');
  await page.goto('/');
  await toDo(page).open();
  const again = toDo(page).panel.getByRole('button', {name: /^Try(ing)? again/});
  await expect(again).toHaveAccessibleName('Try again');
  const reads: string[] = [];
  page.on('request', (request) => reads.push(new URL(request.url()).pathname));
  await again.click();
  await expect.poll(() => reads).toContain('/bank-transactions/review-counts');
  await expect(again).toHaveAccessibleName('Try again');
  expect(reads).not.toContain('/bank-imports');
});

test('when the reminders fail to load, To do lists the rest and Try again adds the statements, which stay when a later check fails', async ({
  page,
  bankData,
}) => {
  await bankData({
    bankName: 'Example Bank',
    accounts: [{transactions: [toCategorize(daysAgo(0).slice(0, 10), '-12.00', 'Example Kiosk')]}],
  });
  await statementFiles(bankData);
  let failing = true;
  await rateLimited(page, `${API_URL}/import-reminders`, {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => failing,
  });
  await page.goto('/');

  const {button, panel: section, rows} = toDo(page);
  await toDo(page).open();
  await expect(rows).toHaveText([/uncategorized/]);
  await expect(section).toContainText("Couldn't check your last imports");
  expect(await countAfterToasts(page, page.getByText("Couldn't check your last imports"))).toBe(1);
  await page.keyboard.press('Escape');
  await expect(button).toHaveAccessibleName('To do');
  await toDo(page).open();
  failing = false;
  const release = await holdRequests(page, `${API_URL}/import-reminders`);
  const retry = section.getByRole('button', {name: /^Try/});
  await retry.focus();
  await animationsSettled(section);
  const before = await boxOf(retry);
  try {
    await retry.press('Enter');
    await expect(retry).toHaveAccessibleName('Trying again…');
    await expect(rows).toHaveText([/uncategorized/]);
    expect(layoutShifts(before, await boxOf(retry))).toEqual([]);
  } finally {
    release();
  }
  await expect(rows.first()).toContainText('Add your Example Card statement');
  await expect(section.getByRole('alert')).toHaveCount(0);
  const total = await rows.count();
  await page.keyboard.press('Escape');
  await expect(button).toHaveAccessibleName(`To do, ${total} open`);
  await toDo(page).open();

  failing = true;
  await refocus(page);
  await expect(section).toContainText("Couldn't check your last imports");
  await expect(rows.first()).toContainText('Add your Example Card statement');
  failing = false;
  await retry.click();
  await expect(section).not.toContainText("Couldn't check your last imports");
});

for (const {name, viewport} of [
  {name: 'phone', viewport: {width: 393, height: 852}},
  {name: 'desktop', viewport: {width: 1440, height: 900}},
])
  test.describe(`on a ${name}`, () => {
    // Playwright: page.route misses requests a service worker answers.
    test.use({viewport, serviceWorkers: 'block'});

    test('To do lists each out-of-date account to import, and Import opens Add data', async ({
      page,
      bankData,
    }) => {
      await statementFiles(bankData);
      await mockApi<BankConnectionAspsp[]>(page, `${API_URL}/bank-connections/aspsps`, []);
      await page.goto('/');

      await toDo(page).open();
      await expect(toDo(page).rows).toHaveText([
        /^Add your Example Card statementLast imported 40 days agoAdd$/,
        /^Add your Example Savings statementLast imported 36 days agoAdd$/,
        /^Set an import reminderGet an email when a new statement is dueSet$/,
      ]);
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);

      await toDo(page)
        .rows.first()
        .getByRole('button', {name: /^Add your /})
        .click();
      const sheet = addDataPage(page).root;
      await expect(sheet.getByRole('heading', {name: 'Find your bank'})).toBeVisible();
      await page.goBack();
      await expect(sheet).toBeHidden();
      await expect(toDo(page).button).toBeFocused();
    });

    test('Set in To do opens the reminder emails, one per account', async ({page, bankData}) => {
      await statementFiles(bankData);
      await page.goto('/');
      await toDo(page).open();
      await toDo(page).rows.last().getByRole('link', {name: 'Set'}).click();
      await expect(page).toHaveURL(/\/settings\/notifications$/);
      await expect(page.getByRole('region', {name: 'Emails'}).getByRole('switch')).toHaveCount(3);
    });

    test('reminders share one day, which the first one turned on saves and a reload keeps', async ({
      page,
      bankData,
    }) => {
      const ids = await statementFiles(bankData);
      const saves = recordSaves(page);
      await page.goto('/settings/notifications');

      await expect(reminderSwitch(page, 'Example Savings')).toHaveAccessibleDescription(
        'Last imported 36 days ago',
      );
      const day = sendOn(page);
      await expect(day).toHaveAccessibleName('Send on the 1st');
      await expect(day).toBeDisabled();

      const lastRow = reminderSwitch(page, 'Example Joint Account');
      const before = await boxOf(lastRow);
      await reminderSwitch(page, 'Example Savings').click();
      await expect(day).toBeEnabled();
      await expectNextEmail(page, 'Example Savings', ids[1], 1, 'Last imported 36 days ago');
      expect(await boxOf(lastRow)).toEqual(before);
      const release = await holdRequests(page, REMINDER, {method: 'PUT'});
      try {
        await pickDay(page, '12th');
        await expect(day).toHaveAccessibleName('Saving…');
        await expect(reminderSwitch(page, 'Example Savings')).toHaveAccessibleDescription(
          'Last imported 36 days ago',
        );
      } finally {
        release();
      }
      await expect(day).toHaveAccessibleName('Send on the 12th');
      await expectNextEmail(page, 'Example Savings', ids[1], 12, 'Last imported 36 days ago');
      await reminderSwitch(page, 'Example Card').click();
      await expectNextEmail(page, 'Example Card', ids[0], 12, 'Last imported 40 days ago');
      expect(saves).toEqual([
        {id: ids[1], day: 1},
        {id: ids[1], day: 12},
        {id: ids[0], day: 12},
      ]);
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);

      await page.reload();
      await expect(day).toHaveAccessibleName('Send on the 12th');
      await reminderSwitch(page, 'Example Card').click();
      await expect(reminderSwitch(page, 'Example Card')).toHaveAccessibleDescription(
        'Last imported 40 days ago',
      );
    });

    test('once reminders are on, To do lists the accounts to import and asks for no reminder', async ({
      page,
      bankData,
    }) => {
      const ids = await statementFiles(bankData);
      for (const id of [ids[1], ids[0]]) {
        const saved = await page.request.put(`${API_URL}/import-reminders/${id}`, {
          data: {day: 12} satisfies ImportReminderUpdate,
          headers: APP_ORIGIN_HEADERS,
        });
        expect(saved.ok()).toBe(true);
      }
      await page.goto('/');
      await toDo(page).open();
      await expect(toDo(page).rows).toHaveText([
        /^Add your Example Card/,
        /^Add your Example Savings/,
      ]);
    });
  });

const SAVE_FAILED = "Couldn't save. Try again.";
const emails = (page: Page) => page.getByRole('region', {name: 'Emails'});
const emailsFailure = (page: Page) => emails(page).getByRole('alert').filter({hasText: /\S/});

async function remindOnThe5th(page: Page, ids: string[]) {
  for (const id of ids) {
    const saved = await page.request.put(`${API_URL}/import-reminders/${id}`, {
      data: {day: 5} satisfies ImportReminderUpdate,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(saved.status()).toBe(200);
  }
}

test('a new day that saves for only some accounts is reported once, the days differ, and only a date that is known is shown', async ({
  page,
  bankData,
}) => {
  const ids = await statementFiles(bankData);
  await remindOnThe5th(page, ids.slice(0, 2));
  let listFails = false;
  await rateLimited(page, `${API_URL}/import-reminders`, {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => listFails,
  });
  await page.goto('/settings/notifications');
  const day = sendOn(page).first();
  await expect(day).toHaveAccessibleName('Send on the 5th');

  const release = await holdRequests(page, REMINDER, {method: 'PUT'});
  await errorReply(page, `${API_URL}/import-reminders/${ids[0]}`, {
    body: {statusCode: 500, message: 'Example failure'},
  });
  const failed = page.waitForResponse(`${API_URL}/import-reminders/${ids[0]}`);
  try {
    await pickDay(page, '12th');
    await (await failed).finished();
    await expect(day).toHaveAccessibleName('Saving…');
    listFails = true;
  } finally {
    release();
  }
  await expect(emailsFailure(page).first()).toHaveText(SAVE_FAILED);
  expect(await countAfterToasts(page, toasts(page))).toBe(0);
  await expect(day).toHaveAccessibleName('Send on different days');
  expect((await storedReminders(page)).map(({day}) => day)).toEqual([5, 12, null]);
  await expectNextEmail(page, 'Example Savings', ids[1], 12, 'Last imported 36 days ago');
  await expect(reminderSwitch(page, 'Example Card')).toHaveAccessibleDescription(
    'Last imported 40 days ago',
  );
  const unread = emailsFailure(page).filter({hasText: "Couldn't refresh import reminders"});
  await expect(unread).toBeVisible();

  const readAgain = page.waitForResponse(`${API_URL}/import-reminders`);
  await reminderSwitch(page, 'Example Joint Account').click();
  expect((await readAgain).status()).toBe(429);
  await expect(reminderSwitch(page, 'Example Joint Account')).toBeChecked();
  await expect(unread).toBeVisible();

  listFails = false;
  await emails(page).getByRole('button', {name: 'Try again', exact: true}).click();
  await expectNextEmail(page, 'Example Card', ids[0], 5, 'Last imported 40 days ago');
  await expect(emailsFailure(page)).toHaveText([SAVE_FAILED]);

  await page.unroute(`${API_URL}/import-reminders/${ids[0]}`);
  await pickDay(page, '20th');
  await expect(day).toHaveAccessibleName('Send on the 20th');
  await expect(emailsFailure(page)).toHaveCount(0);
});

test('a day still being saved shows no email date and stays locked after leaving Notifications and coming back', async ({
  page,
  bankData,
}) => {
  const ids = await statementFiles(bankData);
  await remindOnThe5th(page, ids.slice(1, 2));
  await page.goto('/settings/notifications');
  const release = await holdRequests(page, REMINDER, {method: 'PUT'});
  try {
    await pickDay(page, '12th');
    await expect(sendOn(page)).toHaveAccessibleName('Saving…');
    await page.getByRole('link', {name: 'Connected apps', exact: true}).click();
    await expect(emails(page)).toBeHidden();
    const read = page.waitForResponse(`${API_URL}/import-reminders`);
    await page.getByRole('link', {name: 'Notifications', exact: true}).click();
    await (await read).finished();
    await expect(sendOn(page)).toHaveAccessibleName('Saving…');
    await expect(reminderSwitch(page, 'Example Savings')).toHaveAccessibleDescription(
      'Last imported 36 days ago',
    );
    await expect(reminderSwitch(page, 'Example Card')).toBeDisabled();
  } finally {
    release();
  }
  await expect(sendOn(page)).toHaveAccessibleName('Send on the 12th');
  await expectNextEmail(page, 'Example Savings', ids[1], 12, 'Last imported 36 days ago');
});

test('when the list of banks fails, the reminders say so, and Try again shows them', async ({
  page,
  bankData,
}) => {
  await statementFiles(bankData);
  let failing = true;
  await errorReply(page, `${API_URL}/bank-connections`, {
    body: {statusCode: 500, message: 'Example failure'},
    when: () => failing,
  });
  await page.goto('/settings/notifications');
  await expect(emailsFailure(page)).toContainText("Couldn't load import reminders");
  failing = false;
  await emails(page).getByRole('button', {name: 'Try again', exact: true}).click();
  await expect(emails(page).getByRole('switch')).toHaveCount(3);
});

async function listWithout(page: Page, id: string, late: 'account' | 'reminder') {
  const list = {isWhole: false, fails: false};
  const without = <Row>(rows: Row[], idOf: (row: Row) => string) =>
    rows.filter((row) => list.isWhole || idOf(row) !== id);
  const lists = {
    account: {
      path: '/bank-connections',
      serve: async (route: Route) => {
        const response = await route.fetch();
        const banks = (await response.json()) as BankConnection[];
        const listed = banks.map((bank) => ({
          ...bank,
          bankAccounts: without(bank.bankAccounts, (account) => account.id),
        }));
        await fulfillJson<BankConnection[]>(route, listed, response);
      },
    },
    reminder: {
      path: '/import-reminders',
      serve: async (route: Route) => {
        const response = await route.fetch();
        const {reminders} = (await response.json()) as ImportReminderList;
        const listed = without(reminders, ({bankAccountId}) => bankAccountId);
        await fulfillJson<ImportReminderList>(route, {reminders: listed}, response);
      },
    },
  };
  const {path, serve} = lists[late];
  await stackSetting(page, `${API_URL}${path}`, serve);
  await rateLimited(page, `${API_URL}${path}`, {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => list.fails,
  });
  return {list, path};
}

for (const late of ['account', 'reminder'] as const) {
  test(`while the ${late} of a new statement is missing from its list, the shared day waits for it, and a list that fails says so`, async ({
    page,
    bankData,
  }) => {
    const ids = await statementFiles(bankData);
    await remindOnThe5th(page, ids);
    const {list, path} = await listWithout(page, ids[0], late);
    const saves = recordSaves(page);
    await page.goto('/settings/notifications');
    const day = sendOn(page).first();
    await expect(emails(page).getByRole('switch')).toHaveCount(2);
    await expect(day).toBeEnabled();

    list.fails = true;
    const release = await holdRequests(page, `${API_URL}${path}`);
    try {
      await day.click();
      const days = page.getByRole('dialog', {name: 'Day of the month'});
      const twelfth = days.getByRole('radio', {name: '12th', exact: true});
      await expect(twelfth).toBeEnabled();
      await refocus(page);
      await expect(twelfth).toBeDisabled();
      await twelfth.press('Enter');
      await expect(days).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(day).toBeDisabled();
      expect(saves).toEqual([]);
    } finally {
      release();
    }
    await expect(emailsFailure(page)).toContainText("Couldn't refresh import reminders");
    await expect(day).toBeDisabled();

    list.fails = false;
    list.isWhole = true;
    await emails(page).getByRole('button', {name: 'Try again', exact: true}).click();
    await expect(emails(page).getByRole('switch')).toHaveCount(3);
    await expect(emailsFailure(page)).toHaveCount(0);
    await expect(day).toBeEnabled();
  });

  test(`while the ${late} of a new statement is missing from its list, To do names no total, and a list that fails says so`, async ({
    page,
    bankData,
  }) => {
    await bankData({
      accounts: [
        {transactions: [toCategorize(daysAgo(0).slice(0, 10), '-12.00', 'Example Kiosk')]},
      ],
    });
    const ids = await statementFiles(bankData);
    const {list} = await listWithout(page, ids[0], late);
    await page.goto('/');
    const {button, panel, rows, open} = toDo(page);
    await open();
    await expect(rows.first()).toContainText('Add your Example Savings statement');
    await page.keyboard.press('Escape');
    await expect(button).toHaveAccessibleName('To do');

    list.fails = true;
    await refocus(page);
    await open();
    await expect(panel).toContainText("Couldn't check your last imports");
    list.fails = false;
    list.isWhole = true;
    await panel.getByRole('button', {name: 'Try again'}).click();
    await expect(rows.first()).toContainText('Add your Example Card statement');
    const total = await rows.count();
    await page.keyboard.press('Escape');
    await expect(button).toHaveAccessibleName(`To do, ${total} open`);
  });
}

for (const {change, wasHidden, before, after, first} of [
  {
    change: 'hidden',
    wasHidden: false,
    before: 'To do, 3 open',
    after: 'To do, 2 open',
    first: 'Add your Example Savings statement',
  },
  {
    change: 'shown again',
    wasHidden: true,
    before: 'To do, 2 open',
    after: 'To do, 3 open',
    first: 'Add your Example Card statement',
  },
])
  test(`once an imported account is ${change} on Accounts, To do counts its statement with the accounts shown`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 1440, height: 900});
    const {connectionId, bankAccounts} = await bankData(STATEMENT_FILES);
    const [{id}] = bankAccounts;
    const saved = await page.request.patch(
      `${API_URL}/bank-connections/${connectionId}/accounts/${id}`,
      {
        data: {isHidden: wasHidden} satisfies UpdateBankAccountRequest,
        headers: APP_ORIGIN_HEADERS,
      },
    );
    expect(saved.ok()).toBe(true);
    const reminders = `${API_URL}/import-reminders`;
    const release = await holdRequests(page, reminders, {serverFirst: true, times: 1});
    await page.goto(`/accounts?accountId=${id}`);
    const {button, panel, rows, open} = toDo(page);
    const {hideSwitch} = accountsPage(page);
    try {
      await expect.poll(() => release.held).toHaveLength(1);
      await hideSwitch.click();
      await expect(button).toHaveAccessibleName(after);
    } finally {
      release();
    }
    await (await release.held[0].response())?.finished();
    await open();
    await expect(rows.first()).toContainText(first);
    await expect(panel).not.toContainText("Couldn't check your last imports");
    await page.keyboard.press('Escape');
    await expect(button).toHaveAccessibleName(after);
    await hideSwitch.click();
    await expect(button).toHaveAccessibleName(before);
  });

test('To do says there is nothing to do only once the account of every reminder is listed', async ({
  page,
  bankData,
}) => {
  const [id] = (
    await bankData({
      statementFiles: true,
      accounts: [{name: 'Example Card', importedAt: daysAgo(3)}],
    })
  ).bankAccounts.map((account) => account.id);
  await remindOnThe5th(page, [id]);
  const {list} = await listWithout(page, id, 'account');
  await page.goto('/');
  const {panel, open} = toDo(page);
  await open();
  await expect(panel).toContainText('Loading what to do');
  await expect(panel).not.toContainText('Nothing to do');
  list.isWhole = true;
  await refocus(page);
  await expect(panel).toContainText('Nothing to do');
});

test('a stopped reminder says so without a date', async ({page, bankData}) => {
  const ids = await statementFiles(bankData);
  await mockReminders(page, [
    reminder(ids[0], {day: 5, paused: true}),
    reminder(ids[1], {lastImportedAt: null}),
  ]);
  await page.goto('/settings/notifications');
  await expect(reminderSwitch(page, 'Example Card')).toHaveAccessibleDescription(
    'Stopped until your next import',
  );
  await expect(reminderSwitch(page, 'Example Savings')).toHaveAccessibleDescription(
    'No statement imported yet',
  );
});

test('a reminder that fails to turn on is off again and says why, and a second press turns it on', async ({
  page,
  bankData,
}) => {
  const ids = await statementFiles(bankData);
  await errorReply(page, REMINDER, {body: {statusCode: 500, message: 'Example failure'}, times: 1});
  await page.goto('/settings/notifications');
  const savings = reminderSwitch(page, 'Example Savings');
  await savings.click();
  await expect(savings).toHaveAccessibleDescription(`Last imported 36 days ago ${SAVE_FAILED}`);
  await expect(savings).not.toBeChecked();
  await savings.click();
  await expect(savings).toBeChecked();
  await expectNextEmail(page, 'Example Savings', ids[1], 1, 'Last imported 36 days ago');
});

for (const width of [390, 1440]) {
  test(`at ${width}px and offline, the reminders keep their dates, one line says why nothing can be changed, and an open day grid keeps its place and takes no press`, async ({
    page,
    context,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 844});
    const ids = await statementFiles(bankData);
    await remindOnThe5th(page, ids.slice(1, 2));
    const saves = recordSaves(page);
    await page.goto('/settings/notifications');
    await expectNextEmail(page, 'Example Savings', ids[1], 5, 'Last imported 36 days ago');
    await sendOn(page).click();
    const days = page.getByRole('dialog', {name: 'Day of the month'});
    await animationsSettled(days);
    const twelfth = days.getByRole('radio', {name: '12th', exact: true});
    const boxes = () => Promise.all([days, twelfth].map(boxOf));
    const before = await boxes();

    await context.setOffline(true);
    await expect(days.getByRole('status')).toHaveText('Offline\u00a0· Connect to save');
    expect(await boxes()).toEqual(before);
    await expect(twelfth).toBeDisabled();
    await twelfth.press('Enter');
    await expect(days).toBeVisible();
    await page.keyboard.press('Escape');

    await expect(emails(page).getByText('Offline\u00a0· Connect to save')).toHaveCount(1);
    const savings = reminderSwitch(page, 'Example Savings');
    await expect(savings).toBeDisabled();
    await expect(savings).toHaveAccessibleDescription(
      /^Next email on 5 .*\s· Last imported 36 days ago$/,
    );
    await expect(sendOn(page)).toBeDisabled();
    expect(saves).toEqual([]);
  });
}

test('on a phone, the reminders load in rows as high as the real ones', async ({
  page,
  bankData,
}) => {
  await page.setViewportSize({width: 390, height: 844});
  await withPushKey(page);
  await statementFiles(bankData);
  await page.goto('/settings/notifications');
  await expect(emails(page).getByRole('switch')).toHaveCount(3);
  const loaded = await boxOf(emails(page));
  const release = await holdRequests(page, `${API_URL}/import-reminders`);
  try {
    await page.reload();
    await expect(emails(page)).toContainText('Loading import reminders');
    expect(await boxOf(emails(page))).toEqual(loaded);
  } finally {
    release();
  }
});

test('the question to set a reminder can be closed for good, and a close that fails brings it back', async ({
  page,
  bankData,
}) => {
  await statementFiles(bankData);
  await page.goto('/');
  await toDo(page).open();
  const outOfDate = [/^Add your Example Card statement/, /^Add your Example Savings statement/];
  const reminder = toDo(page).rows.filter({hasText: 'Set an import reminder'});
  const close = reminder.getByRole('button', {name: /^Close task: /});

  await errorReply(page, `${API_URL}/accounts/me`, {method: 'PATCH', times: 1});
  await close.press('Enter');
  const failure = page.getByText("Couldn't close the reminder. Try again.");
  await expect(failure).toBeVisible();
  expect(await countAfterToasts(page, failure)).toBe(1);
  await expect(close).toBeFocused();

  const saved = page.waitForResponse(
    (response) => response.request().method() === 'PATCH' && response.ok(),
  );
  await close.press('Enter');
  await expect(toDo(page).rows).toHaveText(outOfDate);
  await expect(toDo(page).panel.locator(':focus')).toHaveCount(1);
  await saved;
  await page.reload();
  await toDo(page).open();
  await expect(toDo(page).rows).toHaveText(outOfDate);
});

test('the link in a reminder email asks first, turns the reminder off on a press without logging in, and says so when it could not or the link no longer works', async ({
  page,
}) => {
  const sent: string[] = [];
  let answers = false;
  // eslint-disable-next-line wisp-playwright/mock-helper -- the code arrives only in a reminder email, which the API sends on its own schedule
  await page.route(`${API_URL}/import-reminders/unsubscribe`, async (route) => {
    const {token} = route.request().postDataJSON() as ImportReminderUnsubscribe;
    sent.push(token);
    if (token !== 'example-code') return route.fallback();
    return answers ? route.fulfill({status: 204}) : fulfillError(route, 500);
  });
  const heading = page.getByRole('heading', {level: 1});
  const turnOff = page.getByRole('button', {name: 'Turn off reminder', exact: true});
  const open = async (code: string) => {
    await page.goto('about:blank');
    await page.goto(`/reminder-off#${code}`);
  };

  await open('example-code');
  await expect(page).toHaveTitle('Import reminder · Wisp');
  await expect(heading).toHaveText('Turn off this reminder?');
  await expect(turnOff).toBeEnabled();
  await expectLoaded(page);
  expect(sent).toEqual([]);
  expect(page.url()).not.toContain('?');

  const places = await watchPlaces(page.locator('h1'), page.locator('main button, main a'));
  await turnOff.click();
  await expectSaidOnce(page, failureAtButton(page, "Couldn't turn off the reminder."));
  expect(await places()).toHaveLength(1);
  answers = true;
  await page.getByRole('button', {name: 'Try again', exact: true}).click();
  await expect(heading).toHaveText('The reminder is off');
  await expect(heading).toBeFocused();
  await expect(heading).toHaveAccessibleDescription(
    /^You can turn it back on in Notifications ?\.$/,
  );
  expect(sent).toEqual(['example-code', 'example-code']);

  await open('example-code');
  await turnOff.click();
  await expect(heading).toHaveText('The reminder is off');

  for (const brokenCode of ['A'.repeat(43), 'cut-off-code']) {
    await open(brokenCode);
    await turnOff.click();
    await expect(heading).toHaveText("This link doesn't work");
    await expect(heading).toHaveAccessibleDescription(
      'Log in and turn the reminder off in Settings › Notifications.',
    );
  }
  await open('');
  await expect(heading).toHaveText("This link doesn't work");
  await expect(page.getByRole('link', {name: 'Open Notifications'})).toHaveAttribute(
    'href',
    '/settings/notifications',
  );
});
