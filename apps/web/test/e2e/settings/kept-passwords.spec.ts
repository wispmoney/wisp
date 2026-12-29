import type {Locator, Page} from '@playwright/test';

import {expect, settingsDialog, test} from '../../fixtures';
import {errorReply} from '../../utils/api-mocks';
import {keptRequests} from '../../utils/kept-requests';

const SECRET = 'example-typed-secret';
const CODE = '918273';

const typePassword = (form: Locator) =>
  form.getByLabel('Current password', {exact: true}).fill(SECRET);

async function expectForgotten(page: Page, form: Locator, submit: string, secret = SECRET) {
  await form.getByRole('button', {name: submit, exact: true}).click();
  await expect(
    form
      .getByRole('button', {name: 'Try again', exact: true})
      .or(form.getByRole('alert').filter({hasText: /./}))
      .first(),
  ).toBeVisible();
  expect(await keptRequests(page)).toContain(secret);
  await page.keyboard.press('Escape');
  await expect(form).toBeHidden();
  await expect.poll(() => keptRequests(page)).not.toContain(secret);
}

for (const {path, url, title, submit, type = typePassword} of [
  {
    path: 'profile?form=change-email',
    url: '**/auth/change-email/request',
    title: 'Change email',
    submit: 'Send confirmation link',
    type: async (opened: Locator) => {
      await opened.getByLabel('New email', {exact: true}).fill('new@example.com');
      await typePassword(opened);
    },
  },
  {
    path: 'security?form=change-password',
    url: '**/auth/change-password',
    title: 'Change password',
    submit: 'Change password',
    type: async (opened: Locator) => {
      await typePassword(opened);
      await opened.getByLabel('New password', {exact: true}).fill('another-example-password');
    },
  },
  {
    path: 'security?form=two-factor',
    url: '**/auth/two-factor/setup',
    title: 'Two-factor authentication',
    submit: 'Continue',
  },
  {
    path: 'security?form=two-factor-off',
    url: '**/auth/two-factor/disable',
    title: 'Turn off two-factor authentication',
    submit: 'Turn off',
  },
  {
    path: 'data?form=export-data',
    url: '**/data-exports',
    title: 'Export all data',
    submit: 'Export',
  },
  {
    path: 'data?form=delete-account',
    url: '**/accounts/me',
    title: 'Delete Wisp account',
    submit: 'Delete Wisp account',
  },
  {
    path: 'integrations?form=new-token',
    url: '**/personal-access-tokens',
    title: 'New access token',
    submit: 'Create token',
    type: async (opened: Locator) => {
      await opened.getByLabel('Name', {exact: true}).fill('Example token');
      await typePassword(opened);
    },
  },
])
  test(`${title}, once closed, leaves no typed password in memory`, async ({
    page,
    freshAccount: _account,
  }) => {
    const form = settingsDialog(page).form(title);
    await page.goto(`/settings/${path}`);
    await type(form);
    for (const method of ['POST', 'DELETE']) await errorReply(page, url, {method});
    await expectForgotten(page, form, submit);
  });

test('the code that turns two-factor on is not kept in memory either', async ({
  page,
  freshAccount,
}) => {
  await page.goto('/settings/security?form=two-factor');
  const setup = settingsDialog(page).form('Two-factor authentication');
  await setup.getByLabel('Current password', {exact: true}).fill(freshAccount.password);
  await setup.getByRole('button', {name: 'Continue', exact: true}).click();
  await setup.getByLabel('6-digit code', {exact: true}).fill(CODE);
  await errorReply(page, '**/auth/two-factor/enable');
  await expectForgotten(page, setup, 'Turn on', CODE);
});
