import {faker} from '@faker-js/faker';
import type {EmailVerifyRequest} from '@wisp/contracts';

import {UNVERIFIED_USER_AUTH_FILE, VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {invalidEmailVerifySearchParams} from '../../data/verify-email-params.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  expect,
  home,
  loginForm,
  profileSettings,
  sidebar,
  signupForm,
  test,
  verifyEmailForm,
} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {EmailUtils} from '../../utils/email-utils';
import {countAfterToasts} from '../../utils/toasts';
import {withSearchParams} from '../../utils/url';

const verifyEmailUrl = (params: object) => withSearchParams('/verify-email', params);

test.describe('Email Verification', () => {
  test('shows an error and keeps the form when confirming fails', async ({page}) => {
    let attempts = 0;
    await page.route('**/auth/signup/verify', async (route) => {
      attempts++;
      await fulfillJson(route, {message: 'Verification service unavailable'}, 500);
    });

    await page.goto(verifyEmailUrl({email: 'retry@example.com', code: '123456'}));
    await verifyEmailForm(page).enterPassword(faker.internet.password());

    await expect(page.getByText("Couldn't confirm your email. Try again.")).toBeVisible();
    expect(
      await countAfterToasts(page, page.getByText("Couldn't confirm your email. Try again.")),
    ).toBe(1);
    expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);
    await verifyEmailForm(page).verify.click();
    await expect.poll(() => attempts).toBe(2);
  });

  test.describe('Signup Flow', () => {
    test('should show error for invalid verification code', async ({page}) => {
      await EmailUtils.clearEmails();
      await page.goto('/signup');
      const email = await signupForm(page).signUp();
      const code = await EmailUtils.getVerificationCode(email);

      const wrongCode = code === '123456' ? '111111' : '123456';
      await verifyEmailForm(page).enterCode(wrongCode);
      await expect(page.getByText('This code is invalid or has expired.')).toBeVisible();
      expect(
        await countAfterToasts(page, page.getByText('This code is invalid or has expired.')),
      ).toBe(1);
      expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);
    });

    test('sends a new code from the screen, without a session', async ({page}) => {
      await page.goto('/signup');
      const email = await signupForm(page).signUp();
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await EmailUtils.getVerificationCode(email);
      await EmailUtils.clearEmails();

      await verifyEmailForm(page).resend.click();

      await expect(page.getByText('New verification email sent')).toBeVisible();
      expect(await EmailUtils.countEmailsByRecipient(email, 1)).toBe(1);
    });

    test('shows one error when a new code cannot be sent', async ({page}) => {
      await page.goto('/signup');
      await signupForm(page).signUp();
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await page.route('**/auth/signup/resend', (route) =>
        fulfillJson(route, {message: 'Internal server error'}, 500),
      );

      await verifyEmailForm(page).resend.click();

      await expect(
        page.getByText("Couldn't send a new verification email. Try again."),
      ).toBeVisible();
      expect(
        await countAfterToasts(
          page,
          page.getByText("Couldn't send a new verification email. Try again."),
        ),
      ).toBe(1);
      expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);
      await expect(verifyEmailForm(page).resend).toBeEnabled();
    });

    test('the tab that signed up moves on once the link is confirmed in another tab', async ({
      page,
    }) => {
      const password = faker.internet.password({length: 12});
      await page.goto('/signup');
      const email = await signupForm(page).signUp({password});
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      const code = await EmailUtils.getVerificationCode(email);

      const linkTab = await page.context().newPage();
      await linkTab.goto(verifyEmailUrl({email, code}));
      await verifyEmailForm(linkTab).enterPassword(password);
      await home(linkTab).arrived();
      await linkTab.close();

      await page.bringToFront();
      await page.evaluate(() =>
        document.dispatchEvent(new Event('visibilitychange', {bubbles: true})),
      );
      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/profile$/);
      await expect(profileSettings(page).email).toBeVisible();
    });
  });

  test('a logged-in tab moves on once the email is confirmed elsewhere', async ({
    page,
    request,
  }) => {
    const password = faker.internet.password({length: 12});
    await page.goto('/signup');
    const email = await signupForm(page).signUp({password});
    await expect(page).toHaveURL(/\/verify-email/);
    await expect(verifyEmailForm(page).heading).toBeVisible();
    await page.goto('/login');
    await loginForm(page).logIn(email, password);
    await expect(page).toHaveURL(/\/verify-email/);
    await expect(verifyEmailForm(page).heading).toBeVisible();
    await expect(verifyEmailForm(page).signUpAgain).toBeVisible();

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

    await home(page).arrived();
    await sidebar(page).settings.click();
    await expect(page).toHaveURL(/\/settings\/profile$/);
    await expect(profileSettings(page).email).toBeVisible();
  });

  test.describe('Invalid URL Search Params', () => {
    test.describe('Authenticated + Verified', () => {
      test.use({storageState: VERIFIED_USER_AUTH_FILE});

      test('should redirect to Home with "already been verified" toast for valid but incorrect params', async ({
        page,
      }) => {
        await page.goto(verifyEmailUrl({email: faker.internet.email(), code: '000000'}));

        await expect(page.getByText('Your email has already been verified')).toBeVisible();
        await home(page).arrived();
      });

      for (const {name, params} of invalidEmailVerifySearchParams) {
        test(`should redirect to Home with "already been verified" for ${name}`, async ({page}) => {
          await page.goto(verifyEmailUrl(params));
          await expect(page.getByText('Your email has already been verified')).toBeVisible();
          await home(page).arrived();
        });
      }
    });

    test.describe('Authenticated + Unverified', () => {
      test.use({storageState: UNVERIFIED_USER_AUTH_FILE});

      for (const {name, params} of invalidEmailVerifySearchParams) {
        test(`should not navigate away from /verify-email for ${name}`, async ({page}) => {
          await page.goto(verifyEmailUrl(params));
          await expect(page).toHaveURL(/\/verify-email/);
          await expect(verifyEmailForm(page).heading).toBeVisible();
        });
      }
    });

    test.describe('Unauthenticated', () => {
      test('a link opened in another browser asks for the password and refuses a wrong one', async ({
        page,
        browser,
      }) => {
        await page.goto('/signup');
        const email = await signupForm(page).signUp();
        const code = await EmailUtils.getVerificationCode(email);
        const otherBrowser = await browser.newContext();
        try {
          const otherPage = await otherBrowser.newPage();
          await otherPage.goto(verifyEmailUrl({email, code}));

          await verifyEmailForm(otherPage).enterPassword(faker.internet.password());
          const wrong = otherPage.getByText(
            'The code or password is wrong, or the code has expired.',
          );
          await expect(wrong).toBeVisible();
          expect(await countAfterToasts(otherPage, wrong)).toBe(1);
          expect(await countAfterToasts(otherPage, otherPage.locator('[data-sonner-toast]'))).toBe(
            0,
          );
        } finally {
          await otherBrowser.close();
        }
      });

      for (const {name, params, hasEmail} of invalidEmailVerifySearchParams) {
        if (hasEmail) {
          test(`asks for the code and password for ${name}`, async ({page}) => {
            await page.goto(verifyEmailUrl(params));
            await expect(page).toHaveURL(/\/verify-email/);
            await expect(verifyEmailForm(page).heading).toBeVisible();
            await expect(verifyEmailForm(page).password).toBeVisible();
          });
        } else {
          test(`should redirect to Login with "Invalid verification link" for ${name}`, async ({
            page,
          }) => {
            await page.goto(verifyEmailUrl(params));
            await expect(page).toHaveURL('/login');
            await expect(loginForm(page).email).toBeVisible();
            await expect(page.getByText('Invalid verification link')).toBeVisible();
            expect(await countAfterToasts(page, page.getByText('Invalid verification link'))).toBe(
              1,
            );
          });
        }
      }
    });

    test('a logged-in tab signs up again by logging out first', async ({page}) => {
      const password = faker.internet.password({length: 12});
      await page.goto('/signup');
      const email = await signupForm(page).signUp({password});
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await page.goto('/login');
      await loginForm(page).logIn(email, password);
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();

      await verifyEmailForm(page).signUpAgain.click();
      await page.waitForURL(/\/signup$/);
      await expect(signupForm(page).email).toBeVisible();
    });
  });
});
