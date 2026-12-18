import {format} from 'date-fns';

import {createAccount} from '../../data/account.data';
import {
  expect,
  home,
  loginForm,
  securitySettings,
  settingsDialog,
  sidebar,
  test,
} from '../../fixtures';
import {countAfterToasts} from '../../utils/toasts';

test.describe('Account Settings: Password change', () => {
  test.beforeEach(async ({page, freshAccount: _account}) => {
    await page.goto('/settings/security');
    await expect(sidebar(page).navigation).toBeVisible();
  });

  test('should change password successfully', async ({page, freshAccount}) => {
    const newPassword = 'newSecurePassword123';
    const security = securitySettings(page);
    const changePasswordButton = security.changePassword;
    const lastChanged = `PasswordLast changed ${format(new Date(), 'd MMM yyyy')}Change`;
    const passwordRow = settingsDialog(page).root.locator('#setting-password');
    await expect(passwordRow).toHaveText(lastChanged);
    await expect(changePasswordButton).toHaveAccessibleName('Change password');
    await changePasswordButton.click();
    const settings = settingsDialog(page).root;
    const form = settings.getByRole('region', {name: 'Change password'});
    await expect(form.getByLabel('Current password', {exact: true})).toBeFocused();
    await expect(form.getByLabel('New password', {exact: true})).toHaveAccessibleDescription(
      'Use at least 8 characters.',
    );
    await expect(settings.locator('header h2')).toHaveText('Change password');
    await settings.getByRole('button', {name: 'Back to Security'}).click();
    await expect(form).toBeHidden();
    await expect(changePasswordButton).toBeFocused();
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/auth/change-password', async (route) => {
      await held;
      return route.fallback();
    });
    await security.changePasswordTo(freshAccount.password, newPassword);
    try {
      await settings.getByRole('button', {name: 'Back to Security'}).click();
      await expect(form).toBeHidden();
      await changePasswordButton.click();
      await expect(security.confirmPassword).toHaveText('Changing password…');
      await expect(security.confirmPassword).toBeDisabled();
    } finally {
      release();
    }
    await expect(page.getByText('Password changed.')).toBeVisible();
    await expect(passwordRow).toHaveText(lastChanged);
    await expect(security.confirmPassword).toHaveText('Change password');
    await settings.getByRole('button', {name: 'Back to Security'}).click();
    await expect(form).toBeHidden();
    await expect(changePasswordButton).toBeFocused();

    await settingsDialog(page).logOut();
    await expect(page).toHaveURL('/login');
    await expect(loginForm(page).email).toBeVisible();

    await loginForm(page).logIn(freshAccount.email, newPassword);
    await home(page).arrived();
  });

  test.describe('Validation errors', () => {
    for (const {name, current, next, error} of [
      {
        name: 'incorrect current password',
        current: 'wrongpassword',
        next: 'newSecurePassword123',
        error: 'That password is wrong. Try again.',
      },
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
  test.use({storageState: {cookies: [], origins: []}});

  test('is reported in the open form, or as a toast once it has closed', async ({page}) => {
    await page.route('**/accounts/me', (route) =>
      route.fulfill({json: createAccount({email: 'alex@example.com'})}),
    );
    await page.route('**/auth/sessions', (route) => route.fulfill({json: []}));
    let held: Promise<void> | null = null;
    await page.route('**/auth/change-password', async (route) => {
      await held;
      return route.fulfill({status: 500, json: {message: 'Internal server error'}});
    });
    const message = "Couldn't change your password. Try again.";
    await page.goto('/settings/security');
    await securitySettings(page).changePasswordTo('example-password', 'another-example-password');
    const form = settingsDialog(page).root.getByRole('region', {name: 'Change password'});
    await expect(form.getByRole('alert')).toHaveText(message);
    expect(await countAfterToasts(page, page.getByText(message))).toBe(1);

    let release!: () => void;
    held = new Promise((resolve) => (release = resolve));
    try {
      await securitySettings(page).confirmPassword.click();
      await settingsDialog(page).root.getByRole('button', {name: 'Back to Security'}).click();
      await expect(form).toBeHidden();
    } finally {
      release();
    }
    await expect(page.locator('[data-sonner-toast]').filter({hasText: message})).toBeVisible();
    expect(await countAfterToasts(page, page.getByText(message))).toBe(1);
  });
});
