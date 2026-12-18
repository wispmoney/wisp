import type {Page} from '@playwright/test';
import type {
  BankConnection,
  ImportReminder,
  ImportReminderList,
  ImportReminderUnsubscribe,
  ImportReminderUpdate,
} from '@wisp/contracts';

import {createAccount} from '../../data/account.data';
import {HOME_CONNECTION, HOME_NOW, mockSyntheticHome} from '../../data/home-history.data';
import {API_URL, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {EMPTY_REVIEW_COUNTS, fulfillJson, mockJson} from '../../utils/api-mocks';
import {IMPORTED_FILES, mockFileImport} from '../../utils/file-import';
import {expectNoHorizontalOverflow} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

const DAY_MS = 24 * 60 * 60 * 1000;
const ids = ['411', '412', '413'].map((end) => `00000000-0000-4000-8000-000000000${end}`);
const NAMES = ['Example Card', 'Example Savings', 'Example Joint Account'];

/** Three imported accounts: the first two last imported 40 and 36 days before Home's day, the third 3 days before. */
const FILES: BankConnection = {
  ...IMPORTED_FILES,
  bankAccounts: ids.map((id, index) => ({
    ...IMPORTED_FILES.bankAccounts[0],
    id,
    name: NAMES[index],
  })),
};
const AGES = [40, 36, 3];

function reminders(): ImportReminder[] {
  return ids.map((bankAccountId, index) => ({
    bankAccountId,
    lastImportedAt: new Date(HOME_NOW.getTime() - AGES[index] * DAY_MS).toISOString(),
    outOfDate: AGES[index] > 35,
    day: null,
    paused: false,
    nextEmailDate: null,
  }));
}

/** Answers the reminders from a list each save changes, and records the saves. */
async function mockReminders(page: Page) {
  const state = {
    reminders: reminders(),
    saves: [] as (ImportReminderUpdate & {id: string})[],
    held: Promise.resolve(),
  };
  await page.route(`${API_URL}/import-reminders`, (route) =>
    fulfillJson(route, {reminders: state.reminders} satisfies ImportReminderList),
  );
  await page.route(`${API_URL}/import-reminders/*`, async (route) => {
    const id = new URL(route.request().url()).pathname.split('/').pop()!;
    const {day} = route.request().postDataJSON() as ImportReminderUpdate;
    state.saves.push({id, day});
    await state.held;
    state.reminders = state.reminders.map((reminder) =>
      reminder.bankAccountId === id ? {...reminder, day} : reminder,
    );
    await fulfillJson(
      route,
      state.reminders.find(({bankAccountId}) => bankAccountId === id),
    );
  });
  return state;
}

const needs = (page: Page) =>
  page
    .getByRole('main')
    .getByRole('region', {name: 'Needs you', exact: true})
    .getByRole('listitem');

test.describe('Import reminders', () => {
  test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

  test('when the reminders fail to load, Home lists the rest of what needs the owner and Try again adds the statements', async ({
    page,
  }) => {
    await mockSyntheticHome(page, {connections: [HOME_CONNECTION, FILES]});
    await mockFileImport(page);
    await mockReminders(page);
    let failing = true;
    await page.route(`${API_URL}/import-reminders`, (route) =>
      failing ? fulfillJson(route, {message: 'Too Many Requests'}, 429) : route.fallback(),
    );
    await page.goto('/');

    const section = page.getByRole('main').getByRole('region', {name: 'Needs you', exact: true});
    await expect(needs(page)).toHaveText([/uncategorized/]);
    await expect(section).toContainText("Couldn't check for new statements");
    expect(await countAfterToasts(page, page.getByText("Couldn't check for new statements"))).toBe(
      1,
    );
    failing = false;
    await section.getByRole('button', {name: 'Try again'}).click();
    await expect(needs(page).first()).toContainText('Import your Example Card statement');
    await expect(section.getByRole('alert')).toHaveCount(0);
  });

  for (const viewport of [
    {name: 'phone', width: 393, height: 852},
    {name: 'desktop', width: 1440, height: 900},
  ]) {
    test(`on a ${viewport.name}, Home lists each out-of-date account to import, and reminders share one day, the first leaving nothing to set`, async ({
      page,
    }) => {
      await page.setViewportSize(viewport);
      await mockSyntheticHome(page, {
        connections: [HOME_CONNECTION, FILES],
        reviewCounts: EMPTY_REVIEW_COUNTS,
      });
      await mockFileImport(page);
      // The import sheet's bank list also lists banks to connect.
      await mockJson(page, `${API_URL}/bank-connections/aspsps`, []);
      const api = await mockReminders(page);
      await page.goto('/');

      await expect(needs(page)).toHaveText([
        /^Import your Example Card statementLast imported 40 days agoImport$/,
        /^Import your Example Savings statementLast imported 36 days agoImport$/,
        /^Set an import reminderGet an email when a new statement is dueSet$/,
      ]);
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);

      await needs(page).first().getByRole('button', {name: 'Import'}).click();
      const sheet = page.getByTestId('add-data-sheet');
      await expect(
        sheet.getByRole('heading', {name: 'Which bank is the file from?'}),
      ).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(sheet).toBeHidden();

      await needs(page).last().getByRole('link', {name: 'Set'}).click();
      await expect(page).toHaveURL(/\/settings\/notifications$/);
      const rows = page.getByTestId('import-reminder-row');
      await expect(rows).toHaveCount(3);
      await expect(rows.nth(1)).toHaveText('Example SavingsLast imported 36 days ago');
      const day = page.getByRole('combobox', {name: 'Send on'});
      await expect(day).toHaveText('Send on the 1st');
      await expect(day).toBeDisabled();

      await rows.nth(1).getByRole('switch').click();
      await expect(day).toBeEnabled();
      let release!: () => void;
      api.held = new Promise((resolve) => (release = resolve));
      try {
        await day.click();
        // A dropdown on desktop, a sheet that scrolls to every day on phones.
        if (viewport.name === 'phone') {
          const days = page.getByRole('dialog', {name: 'Day of the month'});
          await days.getByRole('radio').first().hover();
          await page.mouse.wheel(0, 3000);
          await expect(days.getByRole('radio').last()).toBeInViewport({ratio: 1});
          await days.getByRole('radio', {name: '12th', exact: true}).click();
        } else {
          await page.getByRole('option', {name: '12th', exact: true}).click();
        }
        await expect(day).toHaveText('Saving…');
      } finally {
        release();
      }
      await expect(day).toHaveText('Send on the 12th');
      await rows.nth(0).getByRole('switch').click();
      await expect(rows.nth(0).getByRole('switch')).toBeEnabled();
      expect(api.saves).toEqual([
        {id: ids[1], day: 1},
        {id: ids[1], day: 12},
        {id: ids[0], day: 12},
      ]);
      await expectNoHorizontalOverflow(page);
      await expectAccessible(page);

      await page.reload();
      await expect(day).toHaveText('Send on the 12th');
      await page.goto('/');
      await expect(needs(page)).toHaveText([
        /^Import your Example Card/,
        /^Import your Example Savings/,
      ]);
    });
  }

  test('a new day that saves for only some accounts is reported once, and the day field says the days differ', async ({
    page,
  }) => {
    await mockSyntheticHome(page, {connections: [FILES], reviewCounts: EMPTY_REVIEW_COUNTS});
    await mockFileImport(page);
    const api = await mockReminders(page);
    api.reminders = api.reminders.map((reminder, index) =>
      index < 2 ? {...reminder, day: 5} : reminder,
    );
    await page.goto('/settings/notifications');
    const day = page.getByRole('combobox', {name: 'Send on'});
    await expect(day).toHaveText('Send on the 5th');

    // The first account's save fails while the second's is still running.
    await page.route(`${API_URL}/import-reminders/${ids[0]}`, (route) =>
      route.fulfill({status: 500, json: {message: 'Example failure'}}),
    );
    let release!: () => void;
    api.held = new Promise((resolve) => (release = resolve));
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
    expect(api.reminders.map((reminder) => reminder.day)).toEqual([5, 12, null]);
  });

  test('an account made before the reminder step lists out-of-date accounts but is not asked to set one', async ({
    page,
  }) => {
    await mockSyntheticHome(page, {
      connections: [HOME_CONNECTION, FILES],
      reviewCounts: EMPTY_REVIEW_COUNTS,
    });
    await mockJson(
      page,
      `${API_URL}/accounts/me`,
      createAccount({email: 'owner@example.com', importReminderStep: false}),
    );
    await mockFileImport(page);
    await mockReminders(page);
    await page.goto('/');

    await expect(needs(page)).toHaveText([
      /^Import your Example Card statement/,
      /^Import your Example Savings statement/,
    ]);
  });

  test('the link in a reminder email turns it off without logging in, and says so when the link no longer works', async ({
    page,
  }) => {
    await page.route(`${API_URL}/accounts/me`, (route) =>
      fulfillJson(route, {message: 'Unauthorized'}, 401),
    );
    const sent: string[] = [];
    await page.route(`${API_URL}/import-reminders/unsubscribe`, async (route) => {
      const {token} = route.request().postDataJSON() as ImportReminderUnsubscribe;
      sent.push(token);
      if (token === 'example-code') await route.fulfill({status: 204});
      else
        await fulfillJson(
          route,
          {statusCode: 404, message: 'This reminder no longer exists.'},
          404,
        );
    });

    await page.goto('/reminder-off#example-code');
    await expect(page.getByRole('status')).toHaveText(
      "The reminder is off, so it won't email you again. You can turn it back on in Notifications.",
    );
    expect(sent).toEqual(['example-code']);
    expect(page.url()).not.toContain('?');

    await page.goto('about:blank');
    await page.goto('/reminder-off#other-code');
    await expect(page.getByRole('status')).toHaveText(
      "This link doesn't work. Log in and turn the reminder off in Notifications.",
    );
  });
});
