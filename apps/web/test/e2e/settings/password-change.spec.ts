import {format} from 'date-fns';

import {expect, home, loginForm, securitySettings, settingsDialog, test} from '../../fixtures';
import {errorReply, holdRequests} from '../../utils/api-mocks';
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
    const passwordRow = settingsDialog(page)
      .root.getByRole('definition')
      .filter({has: page.getByRole('button', {name: 'Change password'})});
    await expect(passwordRow).toContainText(lastChanged);
    await expect(changePasswordButton).toHaveAccessibleName('Change password');
    await changePasswordButton.click();
    const settings = settingsDialog(page).root;
    const form = settings.getByRole('region', {name: 'Change password'});
    await expect(form.getByLabel('Current password', {exact: true})).toBeFocused();
    await expect(form.getByLabel('New password', {exact: true})).toHaveAccessibleDescription(
      'Use at least 8 characters.',
    );
    await expect(
      settings.getByRole('heading', {name: 'Change password', exact: true}),
    ).toBeVisible();
    await settings.getByRole('button', {name: 'Back to Security'}).click();
    await expect(form).toBeHidden();
    await expect(changePasswordButton).toBeFocused();
    const release = await holdRequests(page, '**/auth/change-password');
    await security.changePasswordTo(freshAccount.password, newPassword);
    try {
      await settings.getByRole('button', {name: 'Back to Security'}).click();
      await expect(form).toBeHidden();
      await changePasswordButton.click();
      await expect(form.getByRole('button', {name: 'Changing password…'})).toBeDisabled();
    } finally {
      release();
    }
    await expect(page.getByText('Password changed.')).toBeVisible();
    await expect(security.confirmPassword).toHaveText('Change password');
    await settings.getByRole('button', {name: 'Back to Security'}).click();
    await expect(form).toBeHidden();
    await expect(changePasswordButton).toBeFocused();
    await expect(passwordRow).toContainText(lastChanged);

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
    const wrong = 'That password is wrong. Try again.';
    await security.changePasswordTo('example-wrong-password', 'newSecurePassword123');
    await expect(page.getByText(wrong)).toBeVisible();
    expect(await countAfterToasts(page, page.getByText(wrong))).toBe(1);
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
        error: 'Required',
      },
      {
        name: 'empty new password',
        current: null,
        next: '',
        error: 'Required',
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
    const form = settingsDialog(page).root.getByRole('region', {name: 'Change password'});
    await expect(form.getByRole('alert')).toHaveText(message);
    expect(await countAfterToasts(page, page.getByText(message))).toBe(1);

    const release = await holdRequests(page, '**/auth/change-password');
    try {
      await securitySettings(page).confirmPassword.click();
      await settingsDialog(page).root.getByRole('button', {name: 'Back to Security'}).click();
      await expect(form).toBeHidden();
    } finally {
      release();
    }
    await expect(toasts(page).filter({hasText: message})).toBeVisible();
    expect(await countAfterToasts(page, page.getByText(message))).toBe(1);
  });
});
