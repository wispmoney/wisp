import type {Locator, Page} from '@playwright/test';
import {type Account, type PersonalAccessTokenCreateRequest} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  loginSettings,
  monthStart,
  settingsDialog,
  test,
} from '../../fixtures';
import {errorReply, holdRequests, loseReplies} from '../../utils/api-mocks';
import {allOf} from '../../utils/layout';
import {OTHER_DEVICE, logInOnOtherDevice} from '../../utils/other-device';
import {toasts} from '../../utils/toasts';
import {enterAuthenticatorCode, expectOnlyDone, turnOnThroughApi} from '../../utils/two-factor';

test.use({serviceWorkers: 'block'});

const UNCONFIRMED = "Couldn't confirm it. Check it before you try again.";
const button = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', {name, exact: true});
const reason = (form: Locator) => form.getByRole('alert').filter({hasText: /./});

async function sendAndLose(page: Page, form: Locator, submit: string, url: string, method: string) {
  const lost = await loseReplies(page, url, {method});
  await button(form, submit).click();
  await expect.poll(() => lost.length).toBe(1);
  await expect(reason(form)).toHaveText(UNCONFIRMED);
  await page.unroute(url);
}

test('an access token whose answer got lost is in the list', async ({page, freshAccount}) => {
  await page.goto('/settings/integrations');
  await button(page, 'New token').click();
  const form = settingsDialog(page).form('New access token');
  await form.getByLabel('Name', {exact: true}).fill('Example tool');
  await form.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
  await sendAndLose(page, form, 'Create token', `${API_URL}/personal-access-tokens`, 'POST');
  await button(form, 'Close').click();
  await expect(page.getByRole('button', {name: /^Delete Example tool/})).toBeVisible();
});

test('two-factor authentication whose answer got lost shows as on, and starting again says what to do about the backup codes', async ({
  page,
  freshAccount,
}) => {
  await page.goto('/settings/login');
  await loginSettings(page).twoFactor.click();
  const form = settingsDialog(page).form('Two-factor authentication');
  const password = form.getByLabel('Current password', {exact: true});
  await password.fill(freshAccount.password);
  await button(form, 'Continue').click();
  await enterAuthenticatorCode(form);
  await sendAndLose(page, form, 'Turn on', `${API_URL}/auth/two-factor/enable`, 'POST');

  await button(form, 'Try again').click();
  await expectOnlyDone(form);
  await button(form, 'Done').click();
  await expect(form).toBeHidden();
  await page.goForward();
  await password.fill(freshAccount.password);
  await button(form, 'Continue').click();
  await expectOnlyDone(form);
  await button(form, 'Done').click();
  await expect(loginSettings(page).twoFactor).toHaveAccessibleName('Two-factor authentication On');
});

test('a two-factor setup whose answer got lost leaves Settings showing that another window turned it on', async ({
  page,
  freshAccount,
}) => {
  await page.goto('/settings/login');
  const {twoFactor} = loginSettings(page);
  await twoFactor.click();
  const form = settingsDialog(page).form('Two-factor authentication');
  await form.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
  await turnOnThroughApi(page.request, freshAccount.password);
  await sendAndLose(page, form, 'Continue', `${API_URL}/auth/two-factor/setup`, 'POST');
  await button(form, 'Close').click();
  await expect(twoFactor).toHaveAccessibleName('Two-factor authentication On');
});

test('a month start whose answer got lost is kept, and the old day can be saved again', async ({
  page,
  freshAccount: _account,
}) => {
  await page.goto('/settings/preferences');
  const {row, sheet, day, save} = monthStart(page);
  const savedDay = async () =>
    ((await (await page.request.get(`${API_URL}/accounts/me`)).json()) as Account).monthStartDay;
  await row.click();
  await day('10th').click();
  await sendAndLose(page, sheet, 'Save', `${API_URL}/accounts/me`, 'PATCH');
  expect(await savedDay()).toBe(10);

  await day('1st').click();
  await save.click();
  await expect(sheet).toBeHidden();
  await expect(row).toContainText('1st');
  expect(await savedDay()).toBe(1);
});

test('a month start read after a lost answer, and slower than the next save, leaves the newly saved day', async ({
  page,
  freshAccount: _account,
}) => {
  await page.goto('/settings/preferences');
  const {row, sheet, day, save} = monthStart(page);
  const reads = `${API_URL}/accounts/me*`;
  const release = await holdRequests(page, reads, {method: 'GET', serverFirst: true, times: 1});
  try {
    await row.click();
    await day('10th').click();
    await sendAndLose(page, sheet, 'Save', `${API_URL}/accounts/me`, 'PATCH');
    await expect.poll(() => release.held.length).toBe(1);
    await day('25th').click();
    await save.click();
    await expect(sheet).toBeHidden();
  } finally {
    release();
  }
  await release.held[0].response();

  await row.click();
  await expect(day('25th')).toBeChecked();
  await button(sheet, 'Close').click();
  await expect(row).toContainText('25th');
});

test('a new password whose answer got lost takes the other devices off the list', async ({
  page,
  playwright,
  freshAccount,
}) => {
  await logInOnOtherDevice(playwright, freshAccount);
  await page.goto('/settings/login');
  const otherDevice = loginSettings(page).otherDevices.filter({hasText: OTHER_DEVICE});
  await expect(otherDevice).toHaveCount(1);
  await loginSettings(page).changePassword.click();
  const form = settingsDialog(page).form('Change password');
  await form.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
  await form.getByLabel('New password', {exact: true}).fill('another-example-password');
  await sendAndLose(page, form, 'Change password', `${API_URL}/auth/change-password`, 'POST');
  await button(form, 'Close').click();
  await expect(form).toBeHidden();
  await expect(otherDevice).toHaveCount(0);
});

test('a new password whose answer got lost leaves no ended token in a list read again while it was sent', async ({
  page,
  freshAccount,
}) => {
  const tokens = `${API_URL}/personal-access-tokens`;
  const created = await page.request.post(tokens, {
    data: {
      name: 'Example tool',
      password: freshAccount.password,
    } satisfies PersonalAccessTokenCreateRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  expect(created.status()).toBe(201);
  const firstRead = page.waitForResponse(tokens);
  await page.goto('/settings/login');
  await firstRead;
  const releaseRead = await holdRequests(page, tokens, {
    method: 'GET',
    serverFirst: true,
    times: 1,
  });
  const releaseSave = await holdRequests(page, `${API_URL}/auth/change-password`, {
    method: 'POST',
    then: async (route) => {
      await route.fetch();
      await route.abort('internetdisconnected');
    },
  });
  try {
    await loginSettings(page).changePassword.click();
    const settings = settingsDialog(page);
    const form = settings.form('Change password');
    await form.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
    await form.getByLabel('New password', {exact: true}).fill('another-example-password');
    await button(form, 'Change password').click();
    await expect.poll(() => releaseSave.held.length).toBe(1);
    await page.keyboard.press('Escape');
    expect(releaseRead.held).toHaveLength(0);
    await settings.section('Connected apps').click();
    await expect.poll(() => releaseRead.held.length).toBe(1);
    releaseSave();
    await expect(toasts(page)).toBeVisible();
  } finally {
    releaseSave();
    releaseRead();
  }
  await expect(page.getByText('No access tokens yet', {exact: true})).toBeVisible();
  await expect(page.getByRole('button', {name: /^Delete Example tool/})).toHaveCount(0);
});

for (const {title, path, open, field, url, submit, choose} of [
  {
    title: 'New access token',
    path: '/settings/integrations',
    open: 'New token',
    field: 'Name',
    url: `${API_URL}/personal-access-tokens`,
    submit: 'Create token',
    choose: async (form: Locator) => {
      await form.getByRole('button', {name: /^Expiration/}).click();
      await form.page().getByRole('menuitemradio', {name: '30 days'}).click();
    },
  },
])
  test(`another choice in "${title}" clears why the last try failed`, async ({
    page,
    freshAccount,
  }) => {
    await page.goto(path);
    await button(page, open).click();
    const form = settingsDialog(page).form(title);
    await form.getByLabel(field, {exact: true}).fill('Example');
    for (const password of await allOf(form.getByLabel('Current password', {exact: true})))
      await password.fill(freshAccount.password);
    await errorReply(page, url, {method: 'POST'});
    await button(form, submit).click();
    await expect(reason(form)).toBeVisible();
    await choose(form);
    await expect(reason(form)).toHaveCount(0);
  });
