import type {Locator, Page} from '@playwright/test';
import {AUTH_ERROR_MESSAGES, type Account, type Tag, type TagSaveRequest} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  profileSettings,
  settingsDialog,
  test,
} from '../../fixtures';
import {errorReply, holdRequests, loseReplies} from '../../utils/api-mocks';
import {OTHER_DEVICE, logInOnOtherDevice} from '../../utils/other-device';
import {toasts} from '../../utils/toasts';
import {enterAuthenticatorCode} from '../../utils/two-factor';

test.use({serviceWorkers: 'block'});

const UNCONFIRMED = "Couldn't confirm it. Check if it worked.";
const button = (scope: Page | Locator, name: string) =>
  scope.getByRole('button', {name, exact: true});
const reason = (form: Locator) => form.getByRole('alert').filter({hasText: /./});

async function sendAndLose(page: Page, form: Locator, submit: string, url: string, method: string) {
  await loseReplies(page, url, {method});
  await button(form, submit).click();
  await expect(reason(form)).toHaveText(UNCONFIRMED);
  await page.unroute(url);
}

const readTags = async (page: Page) =>
  (await (await page.request.get(`${API_URL}/tags`)).json()) as Tag[];

async function openTags(page: Page, names: string[]) {
  for (const name of names)
    await page.request.post(`${API_URL}/tags`, {
      data: {name, color: 'blue'} satisfies TagSaveRequest,
      headers: APP_ORIGIN_HEADERS,
    });
  await page.goto('/settings/tags');
}

test('an access token whose answer got lost is in the list', async ({page, freshAccount}) => {
  await page.goto('/settings/integrations');
  await button(page, 'New token').click();
  const form = settingsDialog(page).form('New access token');
  await form.getByLabel('Name', {exact: true}).fill('Example tool');
  await form.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
  await sendAndLose(page, form, 'Create token', `${API_URL}/personal-access-tokens`, 'POST');
  await button(form, 'Cancel').click();
  await expect(button(page, 'Revoke Example tool')).toBeVisible();
});

test('two-factor authentication whose answer got lost shows as on, and starting again says what to do about the backup codes', async ({
  page,
  freshAccount,
}) => {
  await page.goto('/settings/security');
  await button(page, 'Turn on two-factor authentication').click();
  const form = settingsDialog(page).form('Two-factor setup');
  const password = form.getByLabel('Current password', {exact: true});
  await password.fill(freshAccount.password);
  await button(form, 'Continue').click();
  await enterAuthenticatorCode(form);
  await sendAndLose(page, form, 'Turn on', `${API_URL}/auth/two-factor/enable`, 'POST');

  const isOn = `${AUTH_ERROR_MESSAGES.two_factor_already_on} Without backup codes, turn it off, then on again.`;
  await button(form, 'Turn on').click();
  await expect(reason(form)).toHaveText(isOn);
  await page.keyboard.press('Escape');
  await password.fill(freshAccount.password);
  await button(form, 'Continue').click();
  await expect(reason(form)).toHaveText(isOn);
  await button(form, 'Cancel').click();
  await expect(button(page, 'Turn off two-factor authentication')).toBeVisible();
});

test('a name whose answer got lost shows, and the old name can be saved again', async ({
  page,
  freshAccount,
}) => {
  await page.goto('/settings/profile');
  const {changeName, nameForm, nameInput, saveName, name} = profileSettings(page);
  await changeName.click();
  await nameInput.fill('Example Name');
  await sendAndLose(page, nameForm, 'Save', `${API_URL}/accounts/me`, 'PATCH');
  await expect(page.getByText('Example Name', {exact: true}).first()).toBeVisible();

  await nameInput.fill(freshAccount.name);
  await saveName.click();
  await expect(nameForm).toBeHidden();
  await expect(name).toContainText(freshAccount.name);
  const account = (await (await page.request.get(`${API_URL}/accounts/me`)).json()) as Account;
  expect(account.name).toBe(freshAccount.name);
});

test('a name read after a lost answer, and slower than the next save, leaves the newly saved name', async ({
  page,
  freshAccount: _account,
}) => {
  await page.goto('/settings/profile');
  const {changeName, nameForm, nameInput, saveName, name} = profileSettings(page);
  const reads = `${API_URL}/accounts/me*`;
  const release = await holdRequests(page, reads, {method: 'GET', serverFirst: true, times: 1});
  try {
    await changeName.click();
    await nameInput.fill('Example Name');
    await sendAndLose(page, nameForm, 'Save', `${API_URL}/accounts/me`, 'PATCH');
    await expect.poll(() => release.held.length).toBe(1);
    await nameInput.fill('Example Second');
    await saveName.click();
    await expect(nameForm).toBeHidden();
  } finally {
    release();
  }
  await release.held[0].response();

  await changeName.click();
  await expect(nameInput).toHaveValue('Example Second');
  await button(nameForm, 'Cancel').click();
  await expect(name).toContainText('Example Second');
});

test('a new password whose answer got lost takes the other devices off the list', async ({
  page,
  playwright,
  freshAccount,
}) => {
  await logInOnOtherDevice(playwright, freshAccount);
  await page.goto('/settings/security');
  const otherDevice = page.getByText(OTHER_DEVICE, {exact: true});
  await expect(otherDevice).toBeVisible();
  await button(page, 'Change password').click();
  const form = settingsDialog(page).form('Change password');
  await form.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
  await form.getByLabel('New password', {exact: true}).fill('another-example-password');
  await sendAndLose(page, form, 'Change password', `${API_URL}/auth/change-password`, 'POST');
  await button(form, 'Cancel').click();
  await expect(form).toBeHidden();
  await expect(otherDevice).toHaveCount(0);
});

test('a tag whose answer got lost shows its new name, and the old one can be saved again', async ({
  page,
  freshAccount: _account,
}) => {
  await openTags(page, ['Example one']);
  await page.getByRole('button', {name: /^Example one/}).click();
  const form = settingsDialog(page).form('Edit tag');
  const name = form.getByLabel('Name', {exact: true});
  await name.fill('Example new');
  await sendAndLose(page, form, 'Save', `${API_URL}/tags/*`, 'PATCH');
  await expect(page.getByText('Example new', {exact: true})).toBeVisible();

  await name.fill('Example one');
  await button(form, 'Save').click();
  await expect(form).toBeHidden();
  await expect(page.getByRole('button', {name: /^Example one/})).toBeVisible();
  expect((await readTags(page)).map((tag) => tag.name)).toEqual(['Example one']);
});

test('a new tag whose answer got lost is in the list', async ({page, freshAccount: _account}) => {
  await openTags(page, []);
  await button(page, 'New tag').click();
  const form = settingsDialog(page).form('New tag');
  await form.getByLabel('Name', {exact: true}).fill('Example tag');
  await sendAndLose(page, form, 'Create tag', `${API_URL}/tags`, 'POST');
  await button(form, 'Cancel').click();
  await expect(page.getByRole('button', {name: /^Example tag/})).toBeVisible();
});

test('a merge whose answer got lost ends as merged once the tag is gone', async ({
  page,
  freshAccount: _account,
}) => {
  await openTags(page, ['Example one', 'Example two']);
  await page.getByRole('button', {name: /^Example one/}).click();
  await button(page, 'Merge into another tag').click();
  const form = settingsDialog(page).form('Merge tag');
  await form.getByRole('button', {name: /^Merge into /}).click();
  await page.getByRole('option', {name: 'Example two'}).click();
  await loseReplies(page, `${API_URL}/tags/*/merge`, {method: 'POST'});
  await button(form, 'Merge tag').click();
  await expect(form).toBeHidden();
  await expect(toasts(page)).toHaveText('Merged Example one into Example two');
  await expect(page.getByRole('button', {name: /^Example two/})).toBeVisible();
  await expect(page.getByRole('button', {name: /^Example one/})).toHaveCount(0);
});

test('a merge whose answer got lost names the tag it was sent for, also after another choice', async ({
  page,
  freshAccount: _account,
}) => {
  await openTags(page, ['Example one', 'Example two', 'Example three']);
  await page.getByRole('button', {name: /^Example one/}).click();
  await button(page, 'Merge into another tag').click();
  const form = settingsDialog(page).form('Merge tag');
  const into = form.getByRole('button', {name: /^Merge into /});
  await into.click();
  await page.getByRole('option', {name: 'Example two'}).click();
  const release = await holdRequests(page, `${API_URL}/tags`, {method: 'GET'});
  try {
    await sendAndLose(page, form, 'Merge tag', `${API_URL}/tags/*/merge`, 'POST');
    await into.click();
    await page.getByRole('option', {name: 'Example three'}).click();
    await expect(into).toContainText('Example three');
  } finally {
    release();
  }
  await expect(form).toBeHidden();
  await expect(toasts(page)).toHaveText('Merged Example one into Example two');
});

for (const {title, path, open, field, url, submit, choose} of [
  {
    title: 'New tag',
    path: '/settings/tags',
    open: 'New tag',
    field: 'Name',
    url: `${API_URL}/tags`,
    submit: 'Create tag',
    choose: (form: Locator) => form.getByRole('radio', {name: 'Pink'}).click(),
  },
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
    for (const password of await form.getByLabel('Current password', {exact: true}).all())
      await password.fill(freshAccount.password);
    await errorReply(page, url, {method: 'POST'});
    await button(form, submit).click();
    await expect(reason(form)).toBeVisible();
    await choose(form);
    await expect(reason(form)).toHaveCount(0);
  });
