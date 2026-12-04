import {faker} from '@faker-js/faker';
import type {EmailVerifyRequest} from '@wisp/contracts';

import {UNVERIFIED_USER_AUTH_FILE, VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {invalidEmailVerifySearchParams} from '../../data/verify-email-params.data';
import {API_URL, APP_ORIGIN_HEADERS, expect, test} from '../../fixtures';
import {HomePage} from '../../pages/home.page';
import {VerifyEmailPage} from '../../pages/verify-email.page';
import {fulfillJson} from '../../utils/api-mocks';
import {EmailUtils} from '../../utils/email-utils';
import {countAfterToasts} from '../../utils/toasts';
import {withSearchParams} from '../../utils/url';

const verifyEmailUrl = (params: object) => withSearchParams('/verify-email', params);

test.describe('Email Verification', () => {
  test('shows an error and keeps the form when confirming fails', async ({
    page,
    verifyEmailPage,
  }) => {
    let attempts = 0;
    await page.route('**/auth/signup/verify', async (route) => {
      attempts++;
      await fulfillJson(route, {message: 'Verification service unavailable'}, 500);
    });

    await page.goto(verifyEmailUrl({email: 'retry@example.com', code: '123456'}));
    await verifyEmailPage.inputPasswordAndSubmit(faker.internet.password());

    await expect(verifyEmailPage.confirmFailedError).toBeVisible();
    expect(await countAfterToasts(page, verifyEmailPage.confirmFailedError)).toBe(1);
    expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);
    await verifyEmailPage.verifyCodeButton.click();
    await expect.poll(() => attempts).toBe(2);
  });

  test.describe('Signup Flow', () => {
    test('should show error for invalid verification code', async ({
      page,
      signupPage,
      verifyEmailPage,
    }) => {
      await EmailUtils.clearEmails();
      await signupPage.navigate();
      const email = await signupPage.fillAndSubmitForm();
      const code = await EmailUtils.getVerificationCode(email);

      const wrongCode = code === '123456' ? '111111' : '123456';
      await verifyEmailPage.inputCodeAndSubmit(wrongCode);
      await expect(verifyEmailPage.invalidOrExpiredCodeError).toBeVisible();
      expect(await countAfterToasts(page, verifyEmailPage.invalidOrExpiredCodeError)).toBe(1);
      expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);
    });

    test('sends a new code from the screen, without a session', async ({
      signupPage,
      verifyEmailPage,
    }) => {
      await signupPage.navigate();
      const email = await signupPage.fillAndSubmitForm();
      await verifyEmailPage.expectToBeOnPage();
      await EmailUtils.getVerificationCode(email);
      await EmailUtils.clearEmails();

      await verifyEmailPage.resendCodeButton.click();

      await expect(verifyEmailPage.resendSuccessToastTitle).toBeVisible();
      expect(await EmailUtils.countEmailsByRecipient(email, 1)).toBe(1);
    });

    test('shows one error when a new code cannot be sent', async ({
      page,
      signupPage,
      verifyEmailPage,
    }) => {
      await signupPage.navigate();
      await signupPage.fillAndSubmitForm();
      await verifyEmailPage.expectToBeOnPage();
      await page.route('**/auth/signup/resend', (route) =>
        fulfillJson(route, {message: 'Internal server error'}, 500),
      );

      await verifyEmailPage.resendCodeButton.click();

      await expect(verifyEmailPage.resendFailedError).toBeVisible();
      expect(await countAfterToasts(page, verifyEmailPage.resendFailedError)).toBe(1);
      expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);
      await expect(verifyEmailPage.resendCodeButton).toBeEnabled();
    });

    test('the tab that signed up moves on once the link is confirmed in another tab', async ({
      page,
      signupPage,
      verifyEmailPage,
      homePage,
    }) => {
      const password = faker.internet.password({length: 12});
      await signupPage.navigate();
      const email = await signupPage.fillAndSubmitForm(password);
      await verifyEmailPage.expectToBeOnPage();
      const code = await EmailUtils.getVerificationCode(email);

      const linkTab = await page.context().newPage();
      await linkTab.goto(verifyEmailUrl({email, code}));
      await new VerifyEmailPage(linkTab).inputPasswordAndSubmit(password);
      await new HomePage(linkTab).expectToBeOnPage();
      await linkTab.close();

      await page.bringToFront();
      await page.evaluate(() =>
        document.dispatchEvent(new Event('visibilitychange', {bubbles: true})),
      );
      await homePage.expectToBeOnPage();
      await homePage.expectUserLoggedIn();
    });
  });

  test('a logged-in tab moves on once the email is confirmed elsewhere', async ({
    page,
    request,
    signupPage,
    loginPage,
    verifyEmailPage,
    homePage,
  }) => {
    const password = faker.internet.password({length: 12});
    await signupPage.navigate();
    const email = await signupPage.fillAndSubmitForm(password);
    await verifyEmailPage.expectToBeOnPage();
    await loginPage.navigate();
    await loginPage.login(email, password);
    await verifyEmailPage.expectToBeOnPage();
    await expect(verifyEmailPage.signUpAgainButton).toBeVisible();

    const confirmed = await request.post(`${API_URL}/auth/signup/verify`, {
      data: {
        email,
        code: await EmailUtils.getVerificationCode(email),
        password,
      } satisfies EmailVerifyRequest,
      headers: APP_ORIGIN_HEADERS,
    });
    expect(confirmed.status()).toBe(200);
    await page.evaluate(() =>
      document.dispatchEvent(new Event('visibilitychange', {bubbles: true})),
    );

    await homePage.expectToBeOnPage();
    await homePage.expectUserLoggedIn();
  });

  test.describe('Invalid URL Search Params', () => {
    test.describe('Authenticated + Verified', () => {
      test.use({storageState: VERIFIED_USER_AUTH_FILE});

      test('should redirect to Home with "already been verified" toast for valid but incorrect params', async ({
        page,
        verifyEmailPage,
        homePage,
      }) => {
        await page.goto(verifyEmailUrl({email: faker.internet.email(), code: '000000'}));

        await expect(verifyEmailPage.emailAlreadyVerifiedToast).toBeVisible();
        await homePage.expectToBeOnPage();
      });

      for (const {name, params} of invalidEmailVerifySearchParams) {
        test(`should redirect to Home with "already been verified" for ${name}`, async ({
          page,
          verifyEmailPage,
          homePage,
        }) => {
          await page.goto(verifyEmailUrl(params));
          await expect(verifyEmailPage.emailAlreadyVerifiedToast).toBeVisible();
          await homePage.expectToBeOnPage();
        });
      }
    });

    test.describe('Authenticated + Unverified', () => {
      test.use({storageState: UNVERIFIED_USER_AUTH_FILE});

      for (const {name, params} of invalidEmailVerifySearchParams) {
        test(`should not navigate away from /verify-email for ${name}`, async ({
          page,
          verifyEmailPage,
        }) => {
          await page.goto(verifyEmailUrl(params));
          await verifyEmailPage.expectToBeOnPage();
        });
      }
    });

    test.describe('Unauthenticated', () => {
      test('a link opened in another browser asks for the password and refuses a wrong one', async ({
        browser,
        signupPage,
      }) => {
        await signupPage.navigate();
        const email = await signupPage.fillAndSubmitForm();
        const code = await EmailUtils.getVerificationCode(email);
        const otherBrowser = await browser.newContext();
        try {
          const otherPage = await otherBrowser.newPage();
          const otherVerifyPage = new VerifyEmailPage(otherPage);
          await otherPage.goto(verifyEmailUrl({email, code}));

          await otherVerifyPage.inputPasswordAndSubmit(faker.internet.password());
          await expect(otherVerifyPage.wrongCodeOrPasswordError).toBeVisible();
          expect(await countAfterToasts(otherPage, otherVerifyPage.wrongCodeOrPasswordError)).toBe(
            1,
          );
          expect(await countAfterToasts(otherPage, otherPage.locator('[data-sonner-toast]'))).toBe(
            0,
          );
        } finally {
          await otherBrowser.close();
        }
      });

      for (const {name, params, hasEmail} of invalidEmailVerifySearchParams) {
        if (hasEmail) {
          test(`asks for the code and password for ${name}`, async ({page, verifyEmailPage}) => {
            await page.goto(verifyEmailUrl(params));
            await verifyEmailPage.expectToBeOnPage();
            await expect(verifyEmailPage.passwordInput).toBeVisible();
          });
        } else {
          test(`should redirect to Login with "Invalid verification link" for ${name}`, async ({
            page,
            verifyEmailPage,
            loginPage,
          }) => {
            await page.goto(verifyEmailUrl(params));
            await loginPage.expectToBeOnPage();
            await expect(verifyEmailPage.invalidLinkToastTitle).toBeVisible();
            expect(await countAfterToasts(page, verifyEmailPage.invalidLinkToastTitle)).toBe(1);
          });
        }
      }
    });

    test('a logged-in tab signs up again by logging out first', async ({
      page,
      signupPage,
      loginPage,
      verifyEmailPage,
    }) => {
      const password = faker.internet.password({length: 12});
      await signupPage.navigate();
      const email = await signupPage.fillAndSubmitForm(password);
      await verifyEmailPage.expectToBeOnPage();
      await loginPage.navigate();
      await loginPage.login(email, password);
      await verifyEmailPage.expectToBeOnPage();

      await verifyEmailPage.signUpAgainButton.click();
      await page.waitForURL(/\/signup$/);
      await expect(signupPage.emailInput).toBeVisible();
    });
  });
});
