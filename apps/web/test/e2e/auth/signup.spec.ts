import {faker} from '@faker-js/faker';
import type {CodedErrorResponse, SignUpErrorCode} from '@wisp/contracts';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {VERIFIED_ACCOUNT_EMAIL} from '../../constants/seed.constants';
import {expect, test} from '../../fixtures';
import {HomePage} from '../../pages/home.page';
import {LoginPage} from '../../pages/login.page';
import {expectAccessible} from '../../utils/accessibility';
import {fulfillJson} from '../../utils/api-mocks';
import {EmailUtils} from '../../utils/email-utils';

test.describe('Signup', () => {
  test.beforeEach(async ({signupPage}) => {
    await EmailUtils.clearEmails();
    await signupPage.navigate();
  });

  test.describe('Successful signup flow', () => {
    test('signs up with an email and password alone from a link with a source tag, corrects the address and confirms it with the code', async ({
      page,
      signupPage,
      verifyEmailPage,
      homePage,
      loginPage,
    }) => {
      await page.goto('/accounts?ref=example-newsletter');
      await expect(page).toHaveURL(/\/login\?ref=example-newsletter$/);
      await loginPage.signupLink.click();
      await expect(page).toHaveURL(/\/signup\?ref=example-newsletter$/);
      await expect(signupPage.loginLink).toHaveAttribute('href', '/login?ref=example-newsletter');
      const kept = JSON.stringify([
        await page.context().cookies(),
        await page.evaluate(() => [{...localStorage}, {...sessionStorage}]),
      ]);
      expect(kept).not.toContain('example-newsletter');
      await expect(signupPage.termsLink).toHaveAttribute('href', '/terms');
      await expect(signupPage.privacyLink).toHaveAttribute('href', '/privacy');
      await expectAccessible(page);

      const signUpRequest = page.waitForRequest(
        (request) => request.url().endsWith('/auth/signup') && request.method() === 'POST',
      );
      const mistyped = await signupPage.fillAndSubmitForm();
      expect((await signUpRequest).postDataJSON()).toMatchObject({
        email: mistyped,
        ref: 'example-newsletter',
      });

      await verifyEmailPage.expectToBeOnPage();
      await expect(verifyEmailPage.sentToEmail).toHaveText(mistyped.toLowerCase());
      await expectAccessible(page);
      const corrected = faker.internet.email().toLowerCase();
      await verifyEmailPage.changeAddress(corrected);
      await expect(verifyEmailPage.sentToEmail).toHaveText(corrected);

      await verifyEmailPage.inputCodeAndSubmit(await EmailUtils.getVerificationCode(corrected));

      await homePage.expectToBeOnPage();
      await homePage.expectWelcomeMessage();
      await homePage.expectUserLoggedIn();
      await expectAccessible(page);
    });

    test('should create account, verify email via LINK, and land on home page', async ({
      page,
      signupPage,
      verifyEmailPage,
      homePage,
    }) => {
      const email = await signupPage.fillAndSubmitForm();

      await verifyEmailPage.expectToBeOnPage();
      const message = await EmailUtils.findEmailByRecipient(email);
      const verificationLink = EmailUtils.extractOnboardingVerifyEmailLink(message?.Text);
      await page.goto(verificationLink);

      await homePage.expectToBeOnPage();
      await homePage.expectWelcomeMessage();
      await homePage.expectUserLoggedIn();

      await page.goto(verificationLink);
      await homePage.expectToBeOnPage();
      await homePage.expectUserLoggedIn();
      await expect(homePage.alreadyVerifiedToastTitle).toBeVisible();
    });

    test('should confirm email via LINK in another browser, move the signup tab on, and offer login there', async ({
      browser,
      page,
      signupPage,
      verifyEmailPage,
      homePage,
    }) => {
      // Two browsers each sign in, so this journey needs more than the default budget.
      test.slow();
      const password = faker.internet.password({length: 12});
      const email = await signupPage.fillAndSubmitForm(password);
      await verifyEmailPage.expectToBeOnPage();
      const message = await EmailUtils.findEmailByRecipient(email);

      const otherContext = await browser.newContext({storageState: {cookies: [], origins: []}});
      try {
        const otherPage = await otherContext.newPage();
        const otherLoginPage = new LoginPage(otherPage);
        const otherHomePage = new HomePage(otherPage);
        await otherPage.goto(EmailUtils.extractOnboardingVerifyEmailLink(message?.Text));

        await expect(otherPage.getByText('Email confirmed')).toBeVisible();
        await expect(
          otherPage.getByText('Go back to where you signed up, or log in here.'),
        ).toBeVisible();

        await page.bringToFront();
        await page.evaluate(() =>
          document.dispatchEvent(new Event('visibilitychange', {bubbles: true})),
        );
        await homePage.expectToBeOnPage();
        await homePage.expectWelcomeMessage();
        await homePage.expectUserLoggedIn();

        await otherPage.bringToFront();
        await otherPage.getByTestId('log-in-button').click();
        await expect(otherPage).toHaveURL(/\/login\?email=/);
        await expect(otherLoginPage.emailInput).toHaveValue(email.toLowerCase());
        await otherLoginPage.passwordInput.fill(password);
        await otherLoginPage.submitButton.click();
        await otherHomePage.expectToBeOnPage();
        await otherHomePage.expectUserLoggedIn();
      } finally {
        await otherContext.close();
      }
    });

    test('should redirect to login on link click', async ({page, signupPage}) => {
      await signupPage.loginLink.click();
      expect(page.url()).toContain('/login');
    });
  });

  test('says sign-ups are paused for today and keeps the form', async ({page, signupPage}) => {
    await page.route('**/auth/signup', async (route) => {
      if (route.request().method() !== 'POST') return route.fallback();
      await fulfillJson(
        route,
        {
          statusCode: 503,
          error: 'Service Unavailable',
          message: 'Sign-ups are paused for today. Try again tomorrow.',
          code: 'sign_up_paused',
        } satisfies CodedErrorResponse<SignUpErrorCode>,
        503,
      );
    });

    const email = await signupPage.fillAndSubmitForm();

    await expect(signupPage.pausedMessage).toBeVisible();
    await expectAccessible(page);
    await expect(signupPage.emailInput).toHaveValue(email);
    await expect(page).toHaveURL(/\/signup/);
  });

  test.describe('Signup (Authenticated)', () => {
    test.use({storageState: VERIFIED_USER_AUTH_FILE});

    test('should redirect to home if a logged in user navigates to /signup', async ({
      page,
      signupPage,
      homePage,
    }) => {
      await signupPage.navigate();
      await homePage.expectToBeOnPage();
      await homePage.expectUserLoggedIn();

      expect(page.url()).not.toContain('/signup');
    });
  });

  test.describe('Validation errors', () => {
    test('should show error for email already in use', async ({signupPage}) => {
      await signupPage.emailInput.fill(VERIFIED_ACCOUNT_EMAIL);
      await signupPage.passwordInput.fill(faker.internet.password());
      await signupPage.submitButton.click();

      await expect(signupPage.emailAlreadyInUseError).toBeVisible();
    });

    test('refuses a disposable address at the email field', async ({page, signupPage}) => {
      await signupPage.fillAndSubmitForm(undefined, 'someone@yopmail.com');

      await expect(signupPage.disposableEmailError).toBeVisible();
      await expect(page).toHaveURL(/\/signup/);
    });

    test('should show a required error for each empty field', async ({signupPage}) => {
      await signupPage.submitButton.click();
      await expect(signupPage.requiredError).toHaveCount(2);
    });

    for (const {name, field, value, error} of [
      {
        name: 'password too short',
        field: 'passwordInput',
        value: '123',
        error: 'passwordTooShortError',
      },
      {
        name: 'password too long',
        field: 'passwordInput',
        value: faker.string.alphanumeric(256),
        error: 'passwordTooLongError',
      },
      {
        name: 'invalid email format',
        field: 'emailInput',
        value: 'invalid-email',
        error: 'emailInvalidError',
      },
    ] as const) {
      test(`should show error for ${name}`, async ({signupPage}) => {
        await signupPage[field].fill(value);
        await signupPage.submitButton.click();
        await expect(signupPage[error]).toBeVisible();
      });
    }
  });
});
