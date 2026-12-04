import {faker} from '@faker-js/faker';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {VERIFIED_ACCOUNT_EMAIL} from '../../constants/seed.constants';
import {invalidResetPasswordSearchParams} from '../../data/reset-password-params.data';
import {createVerifiedAccount, expect, test} from '../../fixtures';
import {EmailUtils} from '../../utils/email-utils';
import {recordAuthPageEntrances} from '../../utils/layout';
import {withSearchParams} from '../../utils/url';

test.describe.serial('Password Reset', () => {
  test.describe('Successful Flow', () => {
    test('refuses the current password, then resets to a new one', async ({
      request,
      resetPasswordPage,
      loginPage,
      homePage,
    }) => {
      const account = await createVerifiedAccount(request);
      await resetPasswordPage.openResetLink(account.email);

      await resetPasswordPage.setNewPassword(account.password);
      await expect(resetPasswordPage.samePasswordError).toBeVisible();
      await resetPasswordPage.expectVerifyFormIsVisible();

      const newPassword = faker.internet.password();
      await resetPasswordPage.setNewPassword(newPassword);
      await expect(resetPasswordPage.verifySuccessMessage).toBeVisible();

      await resetPasswordPage.returnToLoginLink.click();
      await loginPage.expectToBeOnPage();
      await loginPage.login(account.email, newPassword);
      await homePage.expectToBeOnPage();
      await homePage.expectUserLoggedIn();
    });
  });

  test.describe('Authenticated Flow', () => {
    test.use({storageState: VERIFIED_USER_AUTH_FILE});

    test('should redirect to home page if a logged in user navigates to /reset-password', async ({
      page,
      resetPasswordPage,
      homePage,
    }) => {
      await resetPasswordPage.navigate();
      await homePage.expectToBeOnPage();
      expect(page.url()).not.toContain('/reset-password');
      await homePage.expectUserLoggedIn();
    });
  });

  test.describe('Request Phase', () => {
    test('should show reset confirmation message, fading in its heading, but not send an email for a non-existent account', async ({
      page,
      resetPasswordPage,
    }) => {
      await EmailUtils.clearEmails();
      const email = faker.internet.email();
      const entrances = await recordAuthPageEntrances(page);
      await resetPasswordPage.requestPasswordReset(email);
      await expect(page.locator('#auth-title')).toHaveCSS('opacity', '1');
      expect(await entrances()).toEqual([
        {element: 'Reset your password', shownAtOnce: true},
        {element: 'form card', shownAtOnce: true},
        {element: 'Check your email', shownAtOnce: false},
      ]);
      const message = await EmailUtils.findEmailByRecipient(email);
      expect(message).toBeUndefined();
    });

    test('should resend and expect 2 emails', async ({resetPasswordPage}) => {
      await EmailUtils.clearEmails();
      await resetPasswordPage.requestPasswordReset(VERIFIED_ACCOUNT_EMAIL);
      let count = await EmailUtils.countEmailsByRecipient(VERIFIED_ACCOUNT_EMAIL, 1);
      expect(count).toBe(1);

      await resetPasswordPage.resendButton.click();
      await expect(resetPasswordPage.resendButton).toBeHidden();

      count = await EmailUtils.countEmailsByRecipient(VERIFIED_ACCOUNT_EMAIL, 2);
      expect(count).toBe(2);
    });

    test('should return to email input form when "use a different email" is clicked', async ({
      resetPasswordPage,
    }) => {
      await resetPasswordPage.requestPasswordReset(VERIFIED_ACCOUNT_EMAIL);
      await resetPasswordPage.useDifferentEmailButton.click();
      await expect(resetPasswordPage.useDifferentEmailButton).toBeHidden();
      await expect(resetPasswordPage.resendButton).toBeHidden();

      await resetPasswordPage.expectRequestFormIsVisible();
    });

    test('should validate the new password on the reset form', async ({resetPasswordPage}) => {
      await resetPasswordPage.openResetLink(VERIFIED_ACCOUNT_EMAIL);
      await resetPasswordPage.expectVerifyFormIsVisible();

      await resetPasswordPage.setNewPassword('');
      await expect(resetPasswordPage.requiredError).toBeVisible();

      await resetPasswordPage.setNewPassword('123');
      await expect(resetPasswordPage.passwordTooShortError).toBeVisible();
    });
  });

  test.describe('Invalid Search Params', () => {
    test('should show "Invalid or expired link" for a validly formatted but incorrect email/token combination', async ({
      page,
      resetPasswordPage,
    }) => {
      await page.goto(
        withSearchParams('/reset-password', {
          email: faker.internet.email(),
          token: faker.string.uuid(),
        }),
      );
      await resetPasswordPage.expectVerifyFormIsVisible();

      await resetPasswordPage.setNewPassword(faker.internet.password());
      await expect(resetPasswordPage.invalidTokenError).toBeVisible();
      await resetPasswordPage.requestNewLink.click();
      await resetPasswordPage.expectRequestFormIsVisible();
    });

    for (const {name, params} of invalidResetPasswordSearchParams) {
      test(`should show request form for: ${name}`, async ({page, resetPasswordPage}) => {
        await page.goto(withSearchParams('/reset-password', params));
        await resetPasswordPage.expectRequestFormIsVisible();
      });
    }
  });
});
