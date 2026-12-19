import {format} from 'date-fns';

import {createAccount} from '../../data/account.data';
import {expect, test} from '../../fixtures';
import {settingsDialog} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';

test.describe('Account Settings: Password change', () => {
  test.beforeEach(async ({freshAccount: _account, securitySettingsPage, homePage}) => {
    await securitySettingsPage.navigate();
    await expect(homePage.navigation).toBeVisible();
  });

  test('should change password successfully', async ({
    freshAccount,
    securitySettingsPage,
    homePage,
    loginPage,
  }) => {
    const newPassword = 'newSecurePassword123';
    const {page, changePasswordButton} = securitySettingsPage;
    // A new account's password was set at sign-up, today.
    const lastChanged = `PasswordLast changed ${format(new Date(), 'd MMM yyyy')}Change`;
    const passwordRow = settingsDialog(page).locator('#setting-password');
    await expect(passwordRow).toHaveText(lastChanged);
    await expect(changePasswordButton).toHaveAccessibleName('Change password');
    await changePasswordButton.click();
    const settings = settingsDialog(page);
    const form = settings.getByRole('region', {name: 'Change password'});
    await expect(form.getByLabel('Current password', {exact: true})).toBeFocused();
    await expect(form.getByLabel('New password', {exact: true})).toHaveAccessibleDescription(
      'Use at least 8 characters.',
    );
    await expect(settings.locator('header h2')).toHaveText('Change password');
    await settings.getByRole('button', {name: 'Back to Security'}).click();
    await expect(form).toBeHidden();
    await expect(changePasswordButton).toBeFocused();
    // A change keeps running when its form is closed, and the form opened again waits for it.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route('**/auth/change-password', async (route) => {
      await held;
      return route.fallback();
    });
    await securitySettingsPage.changePassword(freshAccount.password, newPassword);
    try {
      await settings.getByRole('button', {name: 'Back to Security'}).click();
      await expect(form).toBeHidden();
      await changePasswordButton.click();
      await expect(securitySettingsPage.confirmPasswordButton).toHaveText('Changing password…');
      await expect(securitySettingsPage.confirmPasswordButton).toBeDisabled();
    } finally {
      release();
    }
    await expect(securitySettingsPage.passwordChangedSuccessToast).toBeVisible();
    await expect(passwordRow).toHaveText(lastChanged);
    await expect(securitySettingsPage.confirmPasswordButton).toHaveText('Change password');
    await settings.getByRole('button', {name: 'Back to Security'}).click();
    await expect(form).toBeHidden();
    await expect(changePasswordButton).toBeFocused();

    await homePage.logOut();
    await loginPage.expectToBeOnPage();

    await loginPage.login(freshAccount.email, newPassword);
    await homePage.expectToBeOnPage();
  });

  test.describe('Validation errors', () => {
    for (const {name, current, next, error} of [
      {
        name: 'incorrect current password',
        current: 'wrongpassword',
        next: 'newSecurePassword123',
        error: 'invalidCurrentPasswordError',
      },
      {
        name: 'empty current password',
        current: '',
        next: 'newSecurePassword123',
        error: 'requiredError',
      },
      {
        name: 'empty new password',
        current: null,
        next: '',
        error: 'requiredError',
      },
      {
        name: 'new password being too short',
        current: null,
        next: '123',
        error: 'passwordTooShortError',
      },
    ] as const) {
      test(`should show error for ${name}`, async ({page, freshAccount, securitySettingsPage}) => {
        await securitySettingsPage.changePassword(current ?? freshAccount.password, next);
        await expect(securitySettingsPage[error]).toBeVisible();
        expect(await countAfterToasts(page, securitySettingsPage[error])).toBe(1);
      });
    }
  });
});

test.describe('a password change that fails', () => {
  test.use({storageState: {cookies: [], origins: []}});

  test('is reported in the open form, or as a toast once it has closed', async ({
    page,
    securitySettingsPage,
  }) => {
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
    await securitySettingsPage.changePassword('example-password', 'another-example-password');
    const form = settingsDialog(page).getByRole('region', {name: 'Change password'});
    await expect(form.getByRole('alert')).toHaveText(message);
    expect(await countAfterToasts(page, page.getByText(message))).toBe(1);

    let release!: () => void;
    held = new Promise((resolve) => (release = resolve));
    try {
      await securitySettingsPage.confirmPasswordButton.click();
      await settingsDialog(page).getByRole('button', {name: 'Back to Security'}).click();
      await expect(form).toBeHidden();
    } finally {
      release();
    }
    await expect(page.locator('[data-sonner-toast]').filter({hasText: message})).toBeVisible();
    expect(await countAfterToasts(page, page.getByText(message))).toBe(1);
  });
});
