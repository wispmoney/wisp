import type {Page} from '@playwright/test';

import {API_URL, expect, settingsDialog, test} from '../../fixtures';
import {holdRequests, rateLimited} from '../../utils/api-mocks';
import {boxOf} from '../../utils/layout';
import {pushState, setPush, stubPush, withPushKey} from '../../utils/push-device';
import {camt053, importStatements, statementFile} from '../../utils/statement-files';

test.use({serviceWorkers: 'block'});

test.beforeEach(async ({freshAccount: _account}) => {});

const deviceGroup = (page: Page) =>
  page.getByRole('region', {name: 'Notifications on this device', exact: true});
const deviceNote = (page: Page) => deviceGroup(page).getByRole('status');
const emails = (page: Page) => page.getByRole('region', {name: 'Emails', exact: true});

async function expectOnlyLoading(page: Page) {
  await expect(
    deviceGroup(page).getByText('Bank connections').filter({visible: true}),
  ).toBeVisible();
  await expect(deviceNote(page)).toHaveText('');
}

for (const width of [320, 1440])
  test(`at ${width}px, a browser that blocks notifications is told so once Wisp's settings are in, and nothing moves`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 844});
    await stubPush(page, {permission: 'denied'});
    const settings = `${API_URL}/notifications`;

    const withoutKey = await holdRequests(page, settings, {times: 1});
    await page.goto('/settings/notifications');
    await expect.poll(() => withoutKey.held.length).toBe(1);
    await expectOnlyLoading(page);
    withoutKey();
    await expect(deviceNote(page)).toHaveText("Notifications aren't available yet.");

    await withPushKey(page);
    const withKey = await holdRequests(page, settings, {times: 1});
    await page.reload();
    await expect.poll(() => withKey.held.length).toBe(1);
    await expectOnlyLoading(page);
    const place = await boxOf(emails(page));
    withKey();
    await expect(deviceNote(page)).toHaveText(/^Notifications are blocked\./);
    expect(await boxOf(emails(page))).toEqual(place);
  });

test('a browser that blocks notifications is told so from remembered settings, also offline', async ({
  page,
  context,
}) => {
  await page.setViewportSize({width: 1440, height: 844});
  await stubPush(page, {permission: 'denied'});
  await withPushKey(page);
  await page.goto('/settings/notifications');
  await expect(deviceNote(page)).toHaveText(/^Notifications are blocked\./);
  const settings = settingsDialog(page);
  await settings.section('Preferences').click();
  await expect(settings.title('Preferences')).toBeVisible();
  await context.setOffline(true);
  await settings.section('Notifications').click();
  await expect(deviceNote(page)).toHaveText(/^Notifications are blocked\./);
});

test('the switch waits until this browser says whether it gets notifications, and a failed answer says so with Try again', async ({
  page,
}) => {
  test.setTimeout(30_000);
  await stubPush(page, {permission: 'granted', subscribed: true, readsFail: true});
  await withPushKey(page);
  await page.goto('/settings/notifications');
  await expect.poll(async () => (await pushState(page)).subscriptionReads).toBeGreaterThan(0);
  await expectOnlyLoading(page);
  const place = await boxOf(emails(page));
  await expect(deviceGroup(page).getByRole('alert')).toContainText(
    "Couldn't load notification settings",
    {timeout: 15_000},
  );
  await expect(deviceGroup(page).getByRole('switch')).toHaveCount(0);
  expect(await boxOf(emails(page))).toEqual(place);
  await setPush(page, {readsFail: false});
  await deviceGroup(page).getByRole('button', {name: 'Try again'}).click();
  await expect(deviceGroup(page).getByRole('switch')).toBeChecked();
  expect(await boxOf(emails(page))).toEqual(place);
});

for (const {late, path} of [
  {late: 'account', path: '/bank-connections'},
  {late: 'reminder', path: '/import-reminders'},
])
  test(`Emails asks for no first statement while the ${late} of a new one is loading or can't be loaded`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 1440, height: 844});
    await page.goto('/settings/notifications');
    await expect(emails(page)).toContainText('After you add a statement');
    const settings = settingsDialog(page);
    await settings.section('Preferences').click();
    await importStatements(page.request, [
      statementFile(
        'statement.xml',
        camt053({entries: [{amount: '-23.40', day: '2026-10-01', info: 'Example Grocer'}]}),
      ),
    ]);
    let failing = true;
    await rateLimited(page, `${API_URL}${path}`, {when: () => failing});
    const release = await holdRequests(page, `${API_URL}${path}`);
    try {
      await settings.section('Notifications').click();
      await expect.poll(() => release.held.length).toBeGreaterThan(0);
      await expect(emails(page)).toContainText('Loading import reminders');
      release();
      await expect(emails(page)).toContainText("Couldn't load import reminders");
      await expect(emails(page)).not.toContainText('After you add a statement');
    } finally {
      release();
    }
    failing = false;
    await emails(page).getByRole('button', {name: 'Try again'}).click();
    await expect(emails(page).getByRole('switch')).toBeEnabled();
  });
