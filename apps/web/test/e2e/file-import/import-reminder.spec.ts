import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {expect, statementImport, test} from '../../fixtures';
import {errorReply, holdRequests, mockBankConnections} from '../../utils/api-mocks';
import {routeMockedBankApp} from '../../utils/bank-connections';
import {
  CHECKING,
  FILE_ACCOUNT_ID,
  IMPORTED_FILES,
  TODAY,
  created,
  importFound,
  importSummary,
  mockFileImport,
  openImport,
  statement,
} from '../../utils/file-import';
import {REMINDERS, mockReminders, reminder} from '../../utils/import-reminders';
import {boxOf} from '../../utils/layout';

const OTHER_FILE_ACCOUNT_ID = '00000000-0000-4000-8000-000000000402';

const intoAccounts = (ids: string[]) =>
  importSummary({
    rowsDoubtful: 0,
    accounts: ids.map((id) => ({
      id,
      name: null,
      currency: 'EUR',
      created: true,
      removedWithImport: true,
    })),
  });

test.describe('the monthly reminder on an import, against a mocked API', () => {
  test.use({
    storageState: {cookies: [], origins: []},
    serviceWorkers: 'block',
    timezoneId: 'Europe/Amsterdam',
  });

  test.beforeEach(async ({page, baseURL}) => {
    await page.clock.setFixedTime(TODAY);
    await routeMockedBankApp(page, baseURL);
    await mockBankConnections(page, [MOCK_CONNECTION, IMPORTED_FILES]);
  });

  test('a first import into an account moves nothing when its reminder arrives late, fails to load or loads on the next try', async ({
    page,
  }) => {
    const summary = intoAccounts([FILE_ACCOUNT_ID]);
    const reminders = [reminder(CHECKING.id)];
    await mockReminders(page, reminders);
    await mockFileImport(page, {imports: [], uploads: [created(summary)]});
    const read = page.waitForResponse(REMINDERS);
    await page.goto('/settings/notifications');
    await read;
    await page.getByRole('button', {name: 'Close Settings'}).click();
    reminders.push(reminder(FILE_ACCOUNT_ID));
    let failing = true;
    await errorReply(page, REMINDERS, {
      status: 404,
      when: () => failing,
      body: {statusCode: 404, message: 'Synthetic failure'},
    });
    const release = await holdRequests(page, REMINDERS);
    const files = statementImport(page);
    const dialog = await openImport(page);
    await files.fileInput.setInputFiles([statement('first.xml')]);
    await importFound(dialog);
    let before: Awaited<ReturnType<typeof boxOf>>;
    try {
      await expect(files.wentTo).toHaveCount(1);
      await expect(files.reminder).toHaveCount(0);
      before = await boxOf(files.wentTo);
    } finally {
      release();
    }
    await expect(dialog.getByText("Couldn't load the monthly reminder")).toBeVisible();
    expect(await boxOf(files.wentTo)).toEqual(before);
    failing = false;
    await dialog.getByRole('button', {name: 'Try again'}).click();
    await expect(files.reminder).not.toBeChecked();
    expect(await boxOf(files.wentTo)).toEqual(before);
  });

  test('is on only when every account of the import has one, and turning it on adds the missing ones', async ({
    page,
  }) => {
    const summary = intoAccounts([FILE_ACCOUNT_ID, OTHER_FILE_ACCOUNT_ID]);
    const saves = await mockReminders(page, [
      reminder(FILE_ACCOUNT_ID, {day: 5, nextEmailDate: '2026-12-05'}),
      reminder(OTHER_FILE_ACCOUNT_ID),
    ]);
    await mockFileImport(page, {imports: [summary]});
    await page.goto(`/add-data?step=summary&import=${summary.id}`);
    const files = statementImport(page);
    const day = files.sheet.getByRole('button', {name: /^Day of the month/});
    await expect(files.reminder).not.toBeChecked();
    await expect(files.reminder).toHaveAccessibleDescription('By email, on for 1 of 2 accounts');
    await expect(day).toBeHidden();

    await files.reminder.click();
    await expect(files.reminder).toBeChecked();
    await expect(files.reminder).toHaveAccessibleDescription('Next email on 5 December');
    expect(saves).toEqual([{id: OTHER_FILE_ACCOUNT_ID, day: 5}]);

    await day.click();
    await page.getByRole('menuitemradio', {name: 'Day 17', exact: true}).click();
    await expect(files.reminder).toHaveAccessibleDescription('Next email on 17 December');
    await files.reminder.click();
    await expect(files.reminder).toHaveAccessibleDescription('By email, off');
    expect(saves.slice(1)).toEqual([
      {id: FILE_ACCOUNT_ID, day: 17},
      {id: OTHER_FILE_ACCOUNT_ID, day: 17},
      {id: FILE_ACCOUNT_ID, day: null},
      {id: OTHER_FILE_ACCOUNT_ID, day: null},
    ]);
  });

  test('says when Wisp stopped sending it', async ({page}) => {
    const summary = intoAccounts([FILE_ACCOUNT_ID]);
    await mockReminders(page, [reminder(FILE_ACCOUNT_ID, {day: 5, paused: true})]);
    await mockFileImport(page, {imports: [summary]});
    await page.goto(`/add-data?step=summary&import=${summary.id}`);
    const {reminder: shown} = statementImport(page);
    await expect(shown).toHaveAccessibleDescription('Stopped until your next import');
  });
});
