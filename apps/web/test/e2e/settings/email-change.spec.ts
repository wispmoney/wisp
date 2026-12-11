import {faker} from '@faker-js/faker';
import type {Page} from '@playwright/test';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {
  UNVERIFIED_ACCOUNT_EMAIL,
  VERIFIED_ACCOUNT_EMAIL,
  VERIFIED_ACCOUNT_PASSWORD,
} from '../../constants/seed.constants';
import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {EmailUtils} from '../../utils/email-utils';
import {animationsSettled, boxOf} from '../../utils/layout';
import {settingsDialog} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';

const emailForm = (page: Page) => settingsDialog(page).getByRole('region', {name: 'Change email'});

test.describe('Account Settings: Email change', () => {
  test('Change email opens inside Settings, Back leaves the email as it was, and the change completes through the emailed link', async ({
    page,
    freshAccount,
    accountSettingsPage,
    homePage,
    verifyEmailChangePage,
  }) => {
    const newEmail = faker.internet.email().toLowerCase();
    const form = emailForm(page);

    await accountSettingsPage.navigate();
    await accountSettingsPage.changeEmailButton.click();
    await expect(settingsDialog(page).getByRole('navigation', {name: 'Breadcrumb'})).toHaveText(
      /^Profile\s*Change email$/,
    );
    await expect(form).toContainText(freshAccount.email);
    await expect(accountSettingsPage.newEmailInput).toBeFocused();
    await page.keyboard.type(newEmail);
    await settingsDialog(page).getByRole('button', {name: 'Back to Profile'}).click();
    await expect(form).toBeHidden();
    await expect(accountSettingsPage.changeEmailButton).toBeFocused();
    await expect(homePage.accountEmail).toHaveText(freshAccount.email);

    await accountSettingsPage.requestEmailChange(newEmail, freshAccount.password);
    await expect(accountSettingsPage.emailChangeSentTo).toHaveText(newEmail);
    await accountSettingsPage.emailChangeDoneButton.click();
    await expect(form).toBeHidden();
    await expect(homePage.accountEmail).toHaveText(freshAccount.email);

    const message = await EmailUtils.findEmailByRecipient(newEmail);
    await page.goto(EmailUtils.extractEmailChangeLink(message?.Text));

    await accountSettingsPage.expectToBeOnPage();
    await expect(verifyEmailChangePage.emailChangeSuccessToast).toBeVisible();
    await expect(homePage.accountEmail).toHaveText(newEmail);
  });

  test('should finish the change after logging in from a logged-out link', async ({
    page,
    freshAccount,
    accountSettingsPage,
    homePage,
    loginPage,
    verifyEmailChangePage,
  }) => {
    const newEmail = faker.internet.email().toLowerCase();
    await accountSettingsPage.requestEmailChange(newEmail, freshAccount.password);
    await expect(accountSettingsPage.emailChangeSentTo).toHaveText(newEmail);

    const message = await EmailUtils.findEmailByRecipient(newEmail);
    await page.context().clearCookies();
    await page.goto(EmailUtils.extractEmailChangeLink(message?.Text));

    await expect(verifyEmailChangePage.loginRequiredToast).toBeVisible();
    await page.waitForURL((url) => url.pathname === '/login');
    await loginPage.emailInput.fill(freshAccount.email);
    await loginPage.passwordInput.fill(freshAccount.password);
    await loginPage.submitButton.click();

    await accountSettingsPage.expectToBeOnPage();
    await expect(verifyEmailChangePage.emailChangeSuccessToast).toBeVisible();
    await expect(homePage.accountEmail).toHaveText(newEmail);
  });

  test('should go back to the form with "Use a different email"', async ({
    freshAccount,
    accountSettingsPage,
  }) => {
    const newEmail = faker.internet.email().toLowerCase();
    await accountSettingsPage.navigate();
    await accountSettingsPage.changeEmailButton.click();
    await accountSettingsPage.newEmailInput.fill(newEmail);
    await accountSettingsPage.emailChangePasswordInput.fill(freshAccount.password);
    await accountSettingsPage.sendVerificationLinkButton.click();
    await expect(accountSettingsPage.emailChangeSentTo).toHaveText(newEmail);

    await accountSettingsPage.useDifferentEmailButton.click();

    await expect(accountSettingsPage.newEmailInput).toBeVisible();
    await expect(accountSettingsPage.newEmailInput).toBeEmpty();
    await expect(accountSettingsPage.emailChangePasswordInput).toBeEmpty();
  });

  test('keeps the form while sending, then starts empty when opened again', async ({
    page,
    freshAccount,
    accountSettingsPage,
  }) => {
    let finish!: () => void;
    let intercepted!: () => void;
    const sending = new Promise<void>((resolve) => {
      intercepted = resolve;
    });
    const release = new Promise<void>((resolve) => {
      finish = resolve;
    });
    await page.route('**/auth/change-email/request', async (route) => {
      intercepted();
      await release;
      await route.continue();
    });

    await accountSettingsPage.navigate();
    await accountSettingsPage.changeEmailButton.click();
    await accountSettingsPage.newEmailInput.fill(`pending-${freshAccount.email}`);
    await accountSettingsPage.emailChangePasswordInput.fill(freshAccount.password);
    await accountSettingsPage.sendVerificationLinkButton.click();
    await sending;
    try {
      await expect(accountSettingsPage.sendVerificationLinkButton).toBeDisabled();
      await expect(
        emailForm(page).getByRole('button', {name: 'Cancel', exact: true}),
      ).toBeDisabled();
    } finally {
      finish();
    }
    await expect(accountSettingsPage.emailChangeSentTo).toBeVisible();
    await accountSettingsPage.emailChangeDoneButton.click();
    await accountSettingsPage.changeEmailButton.click();
    await expect(accountSettingsPage.newEmailInput).toBeEmpty();
    await expect(accountSettingsPage.emailChangeSentTo).toBeHidden();
  });

  for (const {name, viewport} of [
    {name: 'desktop', viewport: {width: 1280, height: 900}},
    {name: 'mobile', viewport: {width: 390, height: 844}},
  ]) {
    test.describe(`${name} form actions`, () => {
      test.use({viewport});

      test('puts the main action first: in a row on desktop, stacked full width on a phone', async ({
        page,
        freshAccount,
        accountSettingsPage,
      }) => {
        await accountSettingsPage.navigate();
        await accountSettingsPage.changeEmailButton.click();
        await expect(emailForm(page)).toBeVisible();
        // Relative positions can pass while everything is still scaled by Settings' opening animation.
        await animationsSettled(settingsDialog(page));
        const cancelButton = page.getByRole('button', {name: 'Cancel', exact: true});
        await expect
          .poll(async () => {
            const input = await boxOf(accountSettingsPage.newEmailInput);
            const primary = await boxOf(accountSettingsPage.sendVerificationLinkButton);
            const cancel = await boxOf(cancelButton);
            return name === 'desktop'
              ? primary.x < cancel.x && Math.abs(primary.y - cancel.y) < 1
              : primary.y < cancel.y && Math.abs(primary.width - input.width) < 1;
          })
          .toBe(true);
        const input = await boxOf(accountSettingsPage.newEmailInput);

        await accountSettingsPage.newEmailInput.fill(`new-${freshAccount.email}`);
        await accountSettingsPage.emailChangePasswordInput.fill(freshAccount.password);
        await accountSettingsPage.sendVerificationLinkButton.click();
        await expect(accountSettingsPage.emailChangeSentTo).toBeVisible();
        await expect
          .poll(async () => {
            const done = await boxOf(accountSettingsPage.emailChangeDoneButton);
            const different = await boxOf(accountSettingsPage.useDifferentEmailButton);
            return name === 'desktop'
              ? done.x < different.x && Math.abs(done.y - different.y) < 1
              : done.y < different.y && Math.abs(done.width - input.width) < 1;
          })
          .toBe(true);
      });
    });
  }

  test.describe('Validation errors', () => {
    test.use({storageState: VERIFIED_USER_AUTH_FILE});

    for (const {name, email, password = VERIFIED_ACCOUNT_PASSWORD, error} of [
      {
        name: 'new email is the same as the current one',
        email: VERIFIED_ACCOUNT_EMAIL,
        error: 'sameEmailError',
      },
      {
        name: 'new email is the current one with different casing',
        email: VERIFIED_ACCOUNT_EMAIL.toUpperCase(),
        error: 'sameEmailError',
      },
      {name: 'invalid email format', email: 'not-an-email', error: 'invalidEmailError'},
      {
        name: 'the current password is wrong',
        email: 'wrong-password@example.com',
        password: 'not-the-password',
        error: 'emailChangeInvalidPasswordError',
      },
      {
        name: 'the current password is missing',
        email: 'missing-password@example.com',
        password: '',
        error: 'emailChangeMissingPasswordError',
      },
    ] as const) {
      test(`should show an inline error when ${name}`, async ({accountSettingsPage}) => {
        await accountSettingsPage.requestEmailChange(email, password);

        await expect(accountSettingsPage[error]).toBeVisible();
        await expect(accountSettingsPage.newEmailInput).toHaveValue(email);
        await expect(accountSettingsPage.emailChangeSentTo).toBeHidden();
      });
    }

    test('shows one error and keeps the form when sending the link fails', async ({
      page,
      accountSettingsPage,
    }) => {
      await page.route('**/auth/change-email/request', (route) =>
        fulfillJson(route, {message: 'Internal server error'}, 500),
      );
      const email = 'server-error@example.com';

      await accountSettingsPage.requestEmailChange(email, VERIFIED_ACCOUNT_PASSWORD);

      await expect(emailForm(page).getByRole('alert')).toHaveText(
        "Couldn't send a verification link. Try again.",
      );
      expect(await countAfterToasts(page, accountSettingsPage.emailChangeFailedError)).toBe(1);
      expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);
      await expect(accountSettingsPage.newEmailInput).toHaveValue(email);

      // A failure arriving after the form was left is a toast.
      let release!: () => void;
      const held = new Promise<void>((resolve) => (release = resolve));
      await page.unroute('**/auth/change-email/request');
      await page.route('**/auth/change-email/request', async (route) => {
        await held;
        return fulfillJson(route, {message: 'Internal server error'}, 500);
      });
      try {
        await accountSettingsPage.sendVerificationLinkButton.click();
        await expect(emailForm(page).getByRole('alert')).toHaveCount(0);
        await settingsDialog(page).getByRole('button', {name: 'Back to Profile'}).click();
        await expect(emailForm(page)).toBeHidden();
      } finally {
        release();
      }
      await expect(
        page.locator('[data-sonner-toast]').filter({hasText: "Couldn't send a verification link."}),
      ).toBeVisible();
      expect(await countAfterToasts(page, accountSettingsPage.emailChangeFailedError)).toBe(1);
    });

    test("an address another account uses gets the same 'check your inbox' screen", async ({
      accountSettingsPage,
    }) => {
      await accountSettingsPage.requestEmailChange(
        UNVERIFIED_ACCOUNT_EMAIL.toUpperCase(),
        VERIFIED_ACCOUNT_PASSWORD,
      );

      await expect(accountSettingsPage.emailChangeSentTo).toBeVisible();
    });
  });
});
