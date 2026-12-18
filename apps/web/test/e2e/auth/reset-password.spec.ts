import {faker} from '@faker-js/faker';
import type {Page} from '@playwright/test';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {VERIFIED_ACCOUNT_EMAIL} from '../../constants/seed.constants';
import {invalidResetPasswordSearchParams} from '../../data/reset-password-params.data';
import {
  createVerifiedAccount,
  expect,
  home,
  loginForm,
  profileSettings,
  sidebar,
  test,
} from '../../fixtures';
import {EmailUtils} from '../../utils/email-utils';
import {recordAuthPageEntrances} from '../../utils/layout';
import {withSearchParams} from '../../utils/url';

function resetPassword(page: Page) {
  const email = page.getByRole('textbox', {name: 'Email', exact: true});
  const send = page.getByRole('button', {name: 'Send reset link'});
  const newPassword = page.getByRole('textbox', {name: 'New password', exact: true});
  const reset = page.getByRole('button', {name: 'Reset password'});
  return {
    email,
    send,
    logIn: page.getByRole('link', {name: 'Log in', exact: true}),
    resend: page.getByRole('button', {name: 'Resend email'}),
    useDifferentEmail: page.getByRole('button', {name: 'Use a different email'}),
    newPassword,
    reset,
    async request(address: string) {
      await page.goto('/reset-password');
      await email.fill(address);
      await send.click();
    },
    async setNewPassword(password: string) {
      await newPassword.fill(password);
      await reset.click();
    },
  };
}

async function requestReset(page: Page, address: string) {
  const form = resetPassword(page);
  await form.request(address);
  await expect(page.getByText(address)).toBeVisible();
  await expect(form.resend).toBeVisible();
  await expect(form.useDifferentEmail).toBeVisible();
  await expect(form.logIn).toBeVisible();
}

async function openResetLink(page: Page, address: string) {
  await EmailUtils.clearEmails();
  await requestReset(page, address);
  const message = await EmailUtils.findEmailByRecipient(address);
  await page.goto(EmailUtils.extractResetPasswordLink(message?.Text));
}

async function expectVerifyForm(page: Page) {
  await expect(resetPassword(page).newPassword).toBeVisible();
  await expect(resetPassword(page).reset).toBeVisible();
}

async function expectRequestForm(page: Page) {
  await expect(resetPassword(page).email).toBeVisible();
  await expect(resetPassword(page).send).toBeVisible();
  await expect(resetPassword(page).logIn).toBeVisible();
}

test.describe.serial('Password Reset', () => {
  test.describe('Successful Flow', () => {
    test('refuses the current password, then resets to a new one', async ({page, request}) => {
      const account = await createVerifiedAccount(request);
      await openResetLink(page, account.email);

      await resetPassword(page).setNewPassword(account.password);
      await expect(
        page.getByText('Choose a different password from your current one.'),
      ).toBeVisible();
      await expectVerifyForm(page);

      const newPassword = faker.internet.password();
      await resetPassword(page).setNewPassword(newPassword);
      await expect(page.getByText('Password reset successful')).toBeVisible();

      await page.getByRole('link', {name: 'Go to log in'}).click();
      await expect(page).toHaveURL('/login');
      await expect(loginForm(page).email).toBeVisible();
      await loginForm(page).logIn(account.email, newPassword);
      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/profile$/);
      await expect(profileSettings(page).email).toBeVisible();
    });
  });

  test.describe('Authenticated Flow', () => {
    test.use({storageState: VERIFIED_USER_AUTH_FILE});

    test('should redirect to home page if a logged in user navigates to /reset-password', async ({
      page,
    }) => {
      await page.goto('/reset-password');
      await home(page).arrived();
      expect(page.url()).not.toContain('/reset-password');
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/profile$/);
      await expect(profileSettings(page).email).toBeVisible();
    });
  });

  test.describe('Request Phase', () => {
    test('should show reset confirmation message, fading in its heading, but not send an email for a non-existent account', async ({
      page,
    }) => {
      await EmailUtils.clearEmails();
      const email = faker.internet.email();
      const entrances = await recordAuthPageEntrances(page);
      await requestReset(page, email);
      await expect(page.locator('#auth-title')).toHaveCSS('opacity', '1');
      expect(await entrances()).toEqual([
        {element: 'Reset your password', shownAtOnce: true},
        {element: 'form card', shownAtOnce: true},
        {element: 'Check your email', shownAtOnce: false},
      ]);
      const message = await EmailUtils.findEmailByRecipient(email);
      expect(message).toBeUndefined();
    });

    test('should resend and expect 2 emails', async ({page}) => {
      await EmailUtils.clearEmails();
      await requestReset(page, VERIFIED_ACCOUNT_EMAIL);
      let count = await EmailUtils.countEmailsByRecipient(VERIFIED_ACCOUNT_EMAIL, 1);
      expect(count).toBe(1);

      await resetPassword(page).resend.click();
      await expect(resetPassword(page).resend).toBeHidden();

      count = await EmailUtils.countEmailsByRecipient(VERIFIED_ACCOUNT_EMAIL, 2);
      expect(count).toBe(2);
    });

    test('should return to email input form when "use a different email" is clicked', async ({
      page,
    }) => {
      await requestReset(page, VERIFIED_ACCOUNT_EMAIL);
      await resetPassword(page).useDifferentEmail.click();
      await expect(resetPassword(page).useDifferentEmail).toBeHidden();
      await expect(resetPassword(page).resend).toBeHidden();

      await expectRequestForm(page);
    });

    test('should validate the new password on the reset form', async ({page}) => {
      await openResetLink(page, VERIFIED_ACCOUNT_EMAIL);
      await expectVerifyForm(page);

      await resetPassword(page).setNewPassword('');
      await expect(page.getByText('Required')).toBeVisible();

      await resetPassword(page).setNewPassword('123');
      await expect(page.getByText('Too short. Must be at least 8 characters.')).toBeVisible();
    });
  });

  test.describe('Invalid Search Params', () => {
    test('should show "Invalid or expired link" for a validly formatted but incorrect email/token combination', async ({
      page,
    }) => {
      await page.goto(
        withSearchParams('/reset-password', {
          email: faker.internet.email(),
          token: faker.string.uuid(),
        }),
      );
      await expectVerifyForm(page);

      await resetPassword(page).setNewPassword(faker.internet.password());
      await expect(page.getByText('Invalid or expired link')).toBeVisible();
      await page.getByRole('link', {name: 'Request a new link'}).click();
      await expectRequestForm(page);
    });

    for (const {name, params} of invalidResetPasswordSearchParams) {
      test(`should show request form for: ${name}`, async ({page}) => {
        await page.goto(withSearchParams('/reset-password', params));
        await expectRequestForm(page);
      });
    }
  });
});
