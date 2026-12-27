import type {CreatedPersonalAccessToken, PersonalAccessTokenCreateRequest} from '@wisp/contracts';
import {format} from 'date-fns';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  home,
  loginForm,
  securitySettings,
  settingsDialog,
  test,
} from '../../fixtures';
import {errorReply, holdRequests} from '../../utils/api-mocks';
import {logInOnOtherDevice} from '../../utils/other-device';
import {expectAskedAgain} from '../../utils/settings';
import {countAfterToasts, toasts} from '../../utils/toasts';

test.describe('Account Settings: Password change', () => {
  test.beforeEach(async ({page, freshAccount: _account}) => {
    await page.goto('/settings/security');
    await expect(securitySettings(page).changePassword).toBeVisible();
  });

  test('should change password successfully', async ({page, freshAccount}) => {
    const newPassword = 'newSecurePassword123';
    const security = securitySettings(page);
    const changePasswordButton = security.changePassword;
    const lastChanged = `Last changed ${format(new Date(), 'd MMM yyyy')}`;
    await expect(changePasswordButton).toHaveAccessibleName(`Password ${lastChanged}`);
    await changePasswordButton.click();
    const form = page.getByRole('dialog', {name: 'Change password', exact: true});
    await expect(form.getByLabel('Current password', {exact: true})).toBeFocused();
    await expect(form.getByLabel('New password', {exact: true})).toHaveAccessibleDescription(
      'Use at least 8 characters.',
    );
    await expect(form.getByRole('heading', {name: 'Change password', exact: true})).toBeVisible();
    await settingsDialog(page).closeForm.click();
    await expect(form).toBeHidden();
    await expect(changePasswordButton).toBeFocused();
    const release = await holdRequests(page, '**/auth/change-password');
    await security.changePasswordTo(freshAccount.password, newPassword);
    try {
      await settingsDialog(page).closeForm.click();
      await expect(form).toBeHidden();
      await changePasswordButton.click();
      await expect(form.getByRole('button', {name: 'Changing password…'})).toBeDisabled();
    } finally {
      release();
    }
    await expect(security.confirmPassword).toBeEnabled();
    await settingsDialog(page).closeForm.click();
    await expect(form).toBeHidden();
    await expect(page.getByText('Password changed.')).toBeVisible();
    await expect(changePasswordButton).toBeFocused();
    await expect(changePasswordButton).toHaveAccessibleName(`Password ${lastChanged}`);

    await settingsDialog(page).logOut();
    await expect(page).toHaveURL('/login');
    await expect(loginForm(page).email).toBeVisible();

    await loginForm(page).logIn(freshAccount.email, newPassword);
    await home(page).arrived();
  });

  test('a wrong current password is reported once and asked for again, and the right one changes it', async ({
    page,
    freshAccount,
  }) => {
    const security = securitySettings(page);
    const wrong = 'That password is wrong. Enter your current password.';
    await security.changePasswordTo('example-wrong-password', 'newSecurePassword123');
    await expectAskedAgain(security.currentPassword, wrong);

    await security.currentPassword.fill(freshAccount.password);
    await security.confirmPassword.click();
    await expect(page.getByText('Password changed.')).toBeVisible();
  });

  test.describe('Validation errors', () => {
    for (const {name, current, next, error} of [
      {
        name: 'empty current password',
        current: '',
        next: 'newSecurePassword123',
        error: 'Please enter your current password.',
      },
      {
        name: 'empty new password',
        current: null,
        next: '',
        error: 'Please enter your new password.',
      },
      {
        name: 'new password being too short',
        current: null,
        next: '123',
        error: 'Too short. Must be at least 8 characters.',
      },
    ] as const) {
      test(`should show error for ${name}`, async ({page, freshAccount}) => {
        await securitySettings(page).changePasswordTo(current ?? freshAccount.password, next);
        await expect(page.getByText(error)).toBeVisible();
        expect(await countAfterToasts(page, page.getByText(error))).toBe(1);
      });
    }
  });
});

test('says before it is done that it logs out other devices and ends access tokens, and does', async ({
  page,
  playwright,
  freshAccount,
}) => {
  const device = await logInOnOtherDevice(playwright, freshAccount);
  const created = await page.request.post(`${API_URL}/personal-access-tokens`, {
    data: {
      name: 'Example token',
      password: freshAccount.password,
    } satisfies PersonalAccessTokenCreateRequest,
    headers: APP_ORIGIN_HEADERS,
  });
  const {token} = (await created.json()) as CreatedPersonalAccessToken;
  const client = await playwright.request.newContext({
    baseURL: API_URL,
    extraHTTPHeaders: {
      Authorization: `Bearer ${token}`,
      Accept: 'application/json, text/event-stream',
    },
  });
  const listTools = () =>
    client.post('/mcp', {data: {jsonrpc: '2.0', id: 1, method: 'tools/list', params: {}}});
  expect((await listTools()).status()).toBe(200);

  await page.goto('/settings/security');
  const security = securitySettings(page);
  await expect(security.devices).toHaveCount(2);
  await security.changePassword.click();
  await expect(security.passwordForm).toContainText(
    'Changing your password logs out your other devices and ends your access tokens.',
  );
  await security.currentPassword.fill(freshAccount.password);
  await security.newPassword.fill('another-example-password');
  await security.confirmPassword.click();
  await expect(page.getByText('Password changed.')).toBeVisible();
  await expect(security.devices).toHaveCount(1);
  expect((await device.get('/accounts/me')).status()).toBe(401);
  expect((await listTools()).status()).toBe(401);
});

test.describe('a password change that fails', () => {
  test('is reported in the open form, or as a toast once it has closed', async ({
    page,
    freshAccount,
  }) => {
    await errorReply(page, '**/auth/change-password', {
      body: {statusCode: 500, message: 'Internal server error'},
    });
    const message = "Couldn't change your password. Try again.";
    await page.goto('/settings/security');
    await securitySettings(page).changePasswordTo(
      freshAccount.password,
      'another-example-password',
    );
    const form = page.getByRole('dialog', {name: 'Change password', exact: true});
    await expect(form.getByRole('alert').filter({hasText: /./})).toHaveText(message);
    expect(await countAfterToasts(page, page.getByText(message))).toBe(1);

    const release = await holdRequests(page, '**/auth/change-password');
    try {
      await form.getByRole('button', {name: 'Try again', exact: true}).click();
      await settingsDialog(page).closeForm.click();
      await expect(form).toBeHidden();
    } finally {
      release();
    }
    await expect(toasts(page).filter({hasText: message})).toBeVisible();
    expect(await countAfterToasts(page, page.getByText(message))).toBe(1);
  });
});

test('the form opened again while the password changes closes once it has changed', async ({
  page,
  freshAccount,
}) => {
  await page.goto('/settings/security');
  const security = securitySettings(page);
  const {changePassword, passwordForm} = security;
  const release = await holdRequests(page, '**/auth/change-password');
  await security.changePasswordTo(freshAccount.password, 'another-example-password');
  try {
    await settingsDialog(page).closeForm.click();
    await expect(passwordForm).toBeHidden();
    await changePassword.click();
    await expect(passwordForm.getByRole('button', {name: 'Changing password…'})).toBeDisabled();
  } finally {
    release();
  }
  await expect(page.getByText('Password changed.')).toBeVisible();
  await expect(passwordForm).toBeHidden();
});
