import type {Page} from '@playwright/test';
import type {
  BankConnectionAspsp,
  ImportReminderList,
  ImportReminderUnsubscribe,
  ImportReminderUpdate,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {toCategorize} from '../../data/home-bank-data.data';
import {API_URL, APP_ORIGIN_HEADERS, addDataPage, expect, home, test} from '../../fixtures';
import {expectSaidOnce, failureAtButton} from '../../utils/access-pages';
import {expectAccessible} from '../../utils/accessibility';
import {errorReply, fulfillError, holdRequests, mockApi, rateLimited} from '../../utils/api-mocks';
import {
  boxOf,
  expectLoaded,
  expectNoHorizontalOverflow,
  layoutShifts,
  watchPlaces,
} from '../../utils/layout';
import {refocus} from '../../utils/saved-data';
import {countAfterToasts} from '../../utils/toasts';

const DAY_MS = 24 * 60 * 60 * 1000;
const daysAgo = (days: number) => new Date(Date.now() - days * DAY_MS).toISOString();

const statementFiles = (bankData: (data: TestBankDataRequest) => Promise<TestBankDataResponse>) =>
  bankData({
    statementFiles: true,
    accounts: [
      {name: 'Example Card', importedAt: daysAgo(40)},
      {name: 'Example Savings', importedAt: daysAgo(36)},
      {name: 'Example Joint Account', importedAt: daysAgo(3)},
    ],
  }).then(({bankAccounts}) => bankAccounts.map(({id}) => id));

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

const storedDays = async (page: Page) =>
  (
    (await (await page.request.get(`${API_URL}/import-reminders`)).json()) as ImportReminderList
  ).reminders.map(({day}) => day);

const needs = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('region', {name: 'Needs you', exact: true})
    .getByRole('listitem');

const reminderSwitch = (page: Page, name: string) =>
  page.getByRole('region', {name: 'Emails'}).getByRole('switch', {name});

test.use({timezoneId: 'Europe/Amsterdam'});

test('with file import switched off, Try again in Needs you reads only what failed', async ({
  page,
  bankData,
}) => {
  await bankData({
    accounts: [{transactions: [toCategorize('2026-08-24', '-12.40', 'Example Shop')]}],
  });
  await errorReply(page, '**/bank-imports', {status: 404});
  await rateLimited(page, '**/bank-transactions/review-counts');
  await page.goto('/');
  const section = page.getByRole('main').getByRole('region', {name: 'Needs you', exact: true});
  const again = section.getByRole('button', {name: /^Try(ing)? again/});
  await expect(again).toHaveAccessibleName('Try again');
  const reads: string[] = [];
  page.on('request', (request) => reads.push(new URL(request.url()).pathname));
  await again.click();
  await expect.poll(() => reads).toContain('/bank-transactions/review-counts');
  await expect(again).toHaveAccessibleName('Try again');
  expect(reads).not.toContain('/bank-imports');
});

test('when the reminders fail to load, Home lists the rest of what needs you and Try again adds the statements, which stay when a later check fails', async ({
  page,
  bankData,
}) => {
  await bankData({
    bankName: 'Example Bank',
    accounts: [{transactions: [toCategorize('2026-11-02', '-12.00', 'Example Kiosk')]}],
  });
  await statementFiles(bankData);
  let failing = true;
  await rateLimited(page, `${API_URL}/import-reminders`, {
    body: {statusCode: 429, message: 'Too Many Requests'},
    when: () => failing,
  });
  await page.goto('/');

  const section = page.getByRole('main').getByRole('region', {name: 'Needs you', exact: true});
  await expect(needs(page)).toHaveText([/uncategorized/]);
  await expect(section).toContainText("Couldn't check for new statements");
  expect(await countAfterToasts(page, page.getByText("Couldn't check for new statements"))).toBe(1);
  failing = false;
  const release = await holdRequests(page, `${API_URL}/import-reminders`);
  const retry = section.getByRole('button', {name: /^Try/});
  await retry.focus();
  const before = await boxOf(retry);
  try {
    await retry.press('Enter');
    await expect(retry).toHaveAccessibleName('Trying again…');
    await expect(needs(page)).toHaveText([/uncategorized/]);
    expect(layoutShifts(before, await boxOf(retry))).toEqual([]);
  } finally {
    release();
  }
  await expect(needs(page).first()).toContainText('Import your Example Card statement');
  await expect(section.getByRole('alert')).toHaveCount(0);

  failing = true;
  await refocus(page);
  await expect(section).toContainText("Couldn't check for new statements");
  await expect(needs(page).first()).toContainText('Import your Example Card statement');
  const below = home(page).section('Latest transactions');
  const between = async () => (await boxOf(below)).y - (await boxOf(section)).y;
  const whileFailed = await between();
  failing = false;
  await retry.click();
  await expect(section).not.toContainText("Couldn't check for new statements");
  expect(layoutShifts(whileFailed, await between())).toEqual([]);
});

for (const {name, viewport, pickTwelfth} of [
  {
    name: 'phone',
    viewport: {width: 393, height: 852},
    pickTwelfth: async (page: Page) => {
      const days = page.getByRole('dialog', {name: 'Day of the month'});
      await days.getByRole('radio').first().hover();
      await page.mouse.wheel(0, 3000);
      await expect(days.getByRole('radio').last()).toBeInViewport({ratio: 1});
      await days.getByRole('radio', {name: '12th', exact: true}).click();
    },
  },
  {
    name: 'desktop',
    viewport: {width: 1440, height: 900},
    pickTwelfth: (page: Page) => page.getByRole('option', {name: '12th', exact: true}).click(),
  },
])
  test.describe(`on a ${name}`, () => {
    // Playwright: page.route misses requests a service worker answers.
    test.use({viewport, serviceWorkers: 'block'});

    test('Home lists each out-of-date account to import, and Import opens Add data', async ({
      page,
      bankData,
    }) => {
      await statementFiles(bankData);
      await mockApi<BankConnectionAspsp[]>(page, `${API_URL}/bank-connections/aspsps`, []);
      await page.goto('/');

      await expect(needs(page)).toHaveText([
        /^Import your Example Card statementLast imported 40 days agoImport$/,
        /^Import your Example Savings statementLast imported 36 days agoImport$/,
        /^Set an import reminderGet an email when a new statement is dueSet$/,
      ]);
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);

      await needs(page).first().getByRole('button', {name: 'Import'}).click();
      const sheet = addDataPage(page).root;
      await expect(sheet.getByRole('heading', {name: 'Find your bank'})).toBeVisible();
      await page.goBack();
      await expect(sheet).toBeHidden();
      await expect(needs(page)).toHaveCount(3);
    });

    test('Set on Home opens the reminder emails, one per account', async ({page, bankData}) => {
      await statementFiles(bankData);
      await page.goto('/');
      await needs(page).last().getByRole('link', {name: 'Set'}).click();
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
      const day = page.getByRole('combobox', {name: 'Send on'});
      await expect(day).toHaveText('Send on the 1st');
      await expect(day).toBeDisabled();

      await reminderSwitch(page, 'Example Savings').click();
      await expect(day).toBeEnabled();
      const release = await holdRequests(page, REMINDER, {method: 'PUT'});
      try {
        await day.click();
        await pickTwelfth(page);
        await expect(day).toHaveText('Saving…');
      } finally {
        release();
      }
      await expect(day).toHaveText('Send on the 12th');
      await reminderSwitch(page, 'Example Card').click();
      await expect(reminderSwitch(page, 'Example Card')).toBeEnabled();
      expect(saves).toEqual([
        {id: ids[1], day: 1},
        {id: ids[1], day: 12},
        {id: ids[0], day: 12},
      ]);
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);

      await page.reload();
      await expect(day).toHaveText('Send on the 12th');
    });

    test('once reminders are on, Home lists the accounts to import and asks for no reminder', async ({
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
      await expect(needs(page)).toHaveText([
        /^Import your Example Card/,
        /^Import your Example Savings/,
      ]);
    });
  });

test('a new day that saves for only some accounts is reported once, and the day field says the days differ', async ({
  page,
  bankData,
}) => {
  const ids = await statementFiles(bankData);
  for (const id of ids.slice(0, 2)) {
    const saved = await page.request.put(`${API_URL}/import-reminders/${id}`, {
      data: {day: 5} satisfies ImportReminderUpdate,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(saved.status()).toBe(200);
  }
  await page.goto('/settings/notifications');
  const day = page.getByRole('combobox', {name: 'Send on'});
  await expect(day).toHaveText('Send on the 5th');

  const release = await holdRequests(page, REMINDER, {method: 'PUT'});
  await errorReply(page, `${API_URL}/import-reminders/${ids[0]}`, {
    body: {statusCode: 500, message: 'Example failure'},
  });
  const failed = page.waitForResponse(`${API_URL}/import-reminders/${ids[0]}`);
  try {
    await day.click();
    await page.getByRole('option', {name: '12th', exact: true}).click();
    await (await failed).finished();
    await expect(day).toHaveText('Saving…');
  } finally {
    release();
  }
  const failure = page.getByText("Couldn't save the import reminder. Try again.");
  await expect(failure).toBeVisible();
  expect(await countAfterToasts(page, failure)).toBe(1);
  await expect(day).toHaveText('Send on different days');
  expect(await storedDays(page)).toEqual([5, 12, null]);
});

test('the question to set a reminder can be closed for good, and a close that fails brings it back', async ({
  page,
  bankData,
}) => {
  await statementFiles(bankData);
  await page.goto('/');
  const outOfDate = [
    /^Import your Example Card statement/,
    /^Import your Example Savings statement/,
  ];
  const reminder = needs(page).filter({hasText: 'Set an import reminder'});
  const close = reminder.getByRole('button', {name: 'Close', exact: true});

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
  await expect(needs(page)).toHaveText(outOfDate);
  await expect(page.getByRole('main').locator(':focus')).toHaveCount(1);
  await saved;
  await page.reload();
  await expect(needs(page)).toHaveText(outOfDate);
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
    /^It won't email you again\. You can turn it back on in Notifications ?\.$/,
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
