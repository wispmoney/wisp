import {faker} from '@faker-js/faker';
import type {Page} from '@playwright/test';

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
  await requestReset(page, address);
  const resetLink = async () =>
    EmailUtils.extractResetPasswordLink((await EmailUtils.findEmailByRecipient(address))?.Text);
  await expect.poll(resetLink).not.toBe('');
  await page.goto(await resetLink());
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

test.describe('Password Reset', () => {
  test.describe('Successful Flow', () => {
    test('refuses the current password, then resets to a new one', async ({page, request}) => {
      const account = await createVerifiedAccount(request);
      await openResetLink(page, account.email);

      await resetPassword(page).setNewPassword(account.password);
      await expect(
        page.getByText('This is your current password. Choose a new one.'),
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
    test('should redirect to home page if a logged in user navigates to /reset-password', async ({
      page,
      freshAccount: _account,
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
      const email = EmailUtils.uniqueAddress();
      const entrances = await recordAuthPageEntrances(page);
      await requestReset(page, email);
      await expect(page.getByRole('heading', {level: 1, name: 'Check your email'})).toHaveCSS(
        'opacity',
        '1',
      );
      expect(await entrances()).toEqual([
        {element: 'Reset your password', shownAtOnce: true},
        {element: 'form card', shownAtOnce: true},
        {element: 'Check your email', shownAtOnce: false},
      ]);
      const message = await EmailUtils.findEmailByRecipient(email);
      expect(message).toBeUndefined();
    });

    test('sends the link again on Resend', async ({page, request}) => {
      const {email} = await createVerifiedAccount(request);
      const signUpCode = await EmailUtils.countEmailsByRecipient(email, 1);
      expect(signUpCode).toBe(1);
      await requestReset(page, email);
      expect(await EmailUtils.countEmailsByRecipient(email, 2)).toBe(2);

      await resetPassword(page).resend.click();
      await expect(resetPassword(page).resend).toBeHidden();

      expect(await EmailUtils.countEmailsByRecipient(email, 3)).toBe(3);
    });

    test('should return to email input form when "use a different email" is clicked', async ({
      page,
    }) => {
      await requestReset(page, 'user@example.com');
      await resetPassword(page).useDifferentEmail.click();
      await expect(resetPassword(page).useDifferentEmail).toBeHidden();
      await expect(resetPassword(page).resend).toBeHidden();

      await expectRequestForm(page);
    });

    test('should validate the new password on the reset form', async ({page, request}) => {
      const {email} = await createVerifiedAccount(request);
      await openResetLink(page, email);
      await expectVerifyForm(page);

      await resetPassword(page).setNewPassword('');
      await expect(page.getByText('Required')).toBeVisible();

      await resetPassword(page).setNewPassword('123');
      await expect(page.getByText('Too short. Must be at least 8 characters.')).toBeVisible();
    });
  });

  test.describe('Invalid Search Params', () => {
    test("says the link doesn't work for a validly formatted but incorrect email/token combination", async ({
      page,
    }) => {
      await page.goto(
        withSearchParams('/reset-password', {
          email: EmailUtils.uniqueAddress(),
          token: faker.string.uuid(),
        }),
      );
      await expectVerifyForm(page);

      await resetPassword(page).setNewPassword(faker.internet.password());
      await expect(
        page.getByRole('heading', {name: "This link doesn't work or has expired"}),
      ).toBeVisible();
      await expect(
        page.getByText('Ask for a new password reset link to choose another password.'),
      ).toBeVisible();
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
