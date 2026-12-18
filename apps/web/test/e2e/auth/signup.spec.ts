import {faker} from '@faker-js/faker';
import type {CodedErrorResponse, SignUpErrorCode} from '@wisp/contracts';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {VERIFIED_ACCOUNT_EMAIL} from '../../constants/seed.constants';
import {
  expect,
  home,
  loginForm,
  profileSettings,
  sidebar,
  signupForm,
  test,
  verifyEmailForm,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {fulfillJson} from '../../utils/api-mocks';
import {EmailUtils} from '../../utils/email-utils';

test.describe('Signup', () => {
  test.beforeEach(async ({page}) => {
    await EmailUtils.clearEmails();
    await page.goto('/signup');
  });

  test.describe('Successful signup flow', () => {
    test('signs up with an email and password alone from a link with a source tag, goes back to fix the address and confirms it with the code', async ({
      page,
    }) => {
      test.slow();
      await page.goto('/accounts?ref=example-newsletter');
      await expect(page).toHaveURL(/\/login\?ref=example-newsletter$/);
      await loginForm(page).signUp.click();
      await expect(page).toHaveURL(/\/signup\?ref=example-newsletter$/);
      await expect(signupForm(page).logIn).toHaveAttribute('href', '/login?ref=example-newsletter');
      const kept = JSON.stringify([
        await page.context().cookies(),
        await page.evaluate(() => [{...localStorage}, {...sessionStorage}]),
      ]);
      expect(kept).not.toContain('example-newsletter');
      await expect(page.getByRole('link', {name: 'Terms'})).toHaveAttribute('href', '/terms');
      await expect(page.getByRole('link', {name: 'Privacy notice'})).toHaveAttribute(
        'href',
        '/privacy',
      );
      await expectAccessible(page);

      const signUpRequest = page.waitForRequest(
        (request) => request.url().endsWith('/auth/signup') && request.method() === 'POST',
      );
      const mistyped = await signupForm(page).signUp();
      expect((await signUpRequest).postDataJSON()).toMatchObject({
        email: mistyped,
        ref: 'example-newsletter',
      });

      await expect(page).toHaveURL(/\/verify-email/);

      await expect(verifyEmailForm(page).heading).toBeVisible();
      await expect(verifyEmailForm(page).sentTo(mistyped.toLowerCase())).toBeVisible();
      await expect(verifyEmailForm(page).password).toHaveCount(0);
      await expectAccessible(page);
      await verifyEmailForm(page).signUpAgainLink.click();
      await expect(page).toHaveURL(/\/signup/);
      const corrected = await signupForm(page).signUp();
      await expect(verifyEmailForm(page).sentTo(corrected.toLowerCase())).toBeVisible();

      await verifyEmailForm(page).enterCode(await EmailUtils.getVerificationCode(corrected));

      await home(page).arrived();
      await expect(page.getByText('Welcome to Wisp!')).toBeVisible();
      await expect(page.getByText('Your email has been verified.')).toBeVisible();
      await expectAccessible(page);
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/profile$/);
      await expect(profileSettings(page).email).toBeVisible();
    });

    test('confirms from the emailed link with the sign-up password and lands on home', async ({
      page,
    }) => {
      const password = faker.internet.password({length: 12});
      const email = await signupForm(page).signUp({password});

      await expect(page).toHaveURL(/\/verify-email/);

      await expect(verifyEmailForm(page).heading).toBeVisible();
      const message = await EmailUtils.findEmailByRecipient(email);
      const verificationLink = EmailUtils.extractOnboardingVerifyEmailLink(message?.Text);
      await page.goto(verificationLink);
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await expectAccessible(page);
      await verifyEmailForm(page).enterPassword(password);

      await home(page).arrived();
      await expect(page.getByText('Welcome to Wisp!')).toBeVisible();
      await expect(page.getByText('Your email has been verified.')).toBeVisible();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/profile$/);
      await expect(profileSettings(page).email).toBeVisible();

      await page.goto(verificationLink);
      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/profile$/);
      await expect(profileSettings(page).email).toBeVisible();
      await expect(page.getByText('Your email has already been verified.')).toBeVisible();
    });

    test('should redirect to login on link click', async ({page}) => {
      await signupForm(page).logIn.click();
      expect(page.url()).toContain('/login');
    });
  });

  test('says sign-ups are paused for today and keeps the form', async ({page}) => {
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

    const email = await signupForm(page).signUp();

    await expect(
      page.getByText('Sign-ups are paused for today. Try again tomorrow.'),
    ).toBeVisible();
    await expectAccessible(page);
    await expect(signupForm(page).email).toHaveValue(email);
    await expect(page).toHaveURL(/\/signup/);
  });

  test.describe('Signup (Authenticated)', () => {
    test.use({storageState: VERIFIED_USER_AUTH_FILE});

    test('should redirect to home if a logged in user navigates to /signup', async ({page}) => {
      await page.goto('/signup');
      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/profile$/);
      await expect(profileSettings(page).email).toBeVisible();

      expect(page.url()).not.toContain('/signup');
    });
  });

  test.describe('Validation errors', () => {
    test("an address that already has an account gets the same 'check your email' screen", async ({
      page,
    }) => {
      await signupForm(page).signUp({email: VERIFIED_ACCOUNT_EMAIL});

      await expect(page).toHaveURL(/\/verify-email/);

      await expect(verifyEmailForm(page).heading).toBeVisible();
      await expect(verifyEmailForm(page).sentTo(VERIFIED_ACCOUNT_EMAIL)).toBeVisible();
      await expect(page.getByText(/already in use/i)).toHaveCount(0);
    });

    test('refuses a disposable address at the email field', async ({page}) => {
      await signupForm(page).signUp({email: 'someone@yopmail.com'});

      await expect(
        page.getByText(
          "This looks like a disposable email address. Sign up with an address you'll keep.",
        ),
      ).toBeVisible();
      await expect(page).toHaveURL(/\/signup/);
    });

    test('should show a required error for each empty field', async ({page}) => {
      await signupForm(page).submit.click();
      await expect(page.getByText('Required')).toHaveCount(2);
    });

    for (const {name, field, value, error} of [
      {
        name: 'password too short',
        field: 'password',
        value: '123',
        error: 'Too short. Must be at least 8 characters.',
      },
      {
        name: 'password too long',
        field: 'password',
        value: faker.string.alphanumeric(256),
        error: 'Use 255 characters or fewer.',
      },
      {
        name: 'invalid email format',
        field: 'email',
        value: 'invalid-email',
        error: 'Please enter a valid email address.',
      },
    ] as const) {
      test(`should show error for ${name}`, async ({page}) => {
        await signupForm(page)[field].fill(value);
        await signupForm(page).submit.click();
        await expect(page.getByText(error)).toBeVisible();
      });
    }
  });
});
