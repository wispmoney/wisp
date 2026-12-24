import type {EmailVerifyRequest} from '@wisp/contracts';

import {OTHER_PASSWORD, PASSWORD} from '../../data/auth.data';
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
import {expectSaidOnce, failureAtButton} from '../../utils/access-pages';
import {errorReply} from '../../utils/api-mocks';
import {EmailUtils} from '../../utils/email-utils';
import {
  animationsSettled,
  atLargeText,
  expectNoHorizontalOverflow,
  expectTheme,
  storeTheme,
  watchPlaces,
} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import {withSearchParams} from '../../utils/url';

const verifyEmailUrl = (params: object) => withSearchParams('/verify-email', params);

test.describe('Email Verification', () => {
  for (const {width, theme} of [
    {width: 320, theme: 'dark'},
    {width: 1000, theme: 'light'},
  ] as const)
    test(`a long address fits at ${width}px in ${theme}, also at 150% text`, async ({page}) => {
      await page.setViewportSize({width, height: 700});
      await storeTheme(page, theme);
      const email =
        'a.very.long.address.that.goes.on.and.on.for.a.while@mail.subdomain.example.com';
      await page.goto(verifyEmailUrl({email}));
      await expectTheme(page, theme);
      await expect(
        page.getByText(`Enter the 6-digit code from the email to ${email}.`),
      ).toBeVisible();
      const fits = async () => {
        await expectNoHorizontalOverflow(page);
        const cut = await page
          .locator('main :is(h1, p, label, button)')
          .evaluateAll((parts) =>
            parts
              .filter((part) => part.clientWidth > 0 && part.scrollWidth > part.clientWidth)
              .map((part) => part.textContent),
          );
        expect(cut).toEqual([]);
      };
      await fits();
      await atLargeText(page, fits);
    });

  test('shows an error and keeps the form when confirming fails', async ({page}) => {
    let attempts = 0;
    page.on('request', (request) => {
      if (request.method() === 'POST' && request.url().endsWith('/auth/signup/verify')) attempts++;
    });
    await errorReply(page, '**/auth/signup/verify', {
      body: {statusCode: 500, message: 'Verification service unavailable'},
    });

    await page.goto(verifyEmailUrl({email: 'retry@example.com', code: '123456'}));
    await verifyEmailForm(page).enterPassword(OTHER_PASSWORD);

    await expectSaidOnce(page, failureAtButton(page, "Couldn't confirm your email. Try again."));
    await verifyEmailForm(page).verify.click();
    await expect.poll(() => attempts).toBe(2);
  });

  test.describe('Signup Flow', () => {
    test('should show error for invalid verification code', async ({page}) => {
      await page.goto('/signup');
      const email = await signupForm(page).signUp();
      const code = await EmailUtils.getVerificationCode(email);

      const wrongCode = String((Number(code) + 1) % 1_000_000).padStart(code.length, '0');
      await verifyEmailForm(page).enterCode(wrongCode);
      await expectSaidOnce(
        page,
        page
          .getByRole('alert')
          .filter({hasText: 'This code is wrong or has expired. Check it, or ask for a new one.'}),
      );
      const {code: field} = verifyEmailForm(page);
      await expect(field).toBeFocused();
      await expect(field).toHaveAttribute('aria-invalid', 'true');
      await field.press('Backspace');
      await expect(field).not.toHaveAttribute('aria-invalid');
    });

    test('sends a new code from the screen, without a session', async ({page}) => {
      await page.goto('/signup');
      const email = await signupForm(page).signUp();
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await EmailUtils.getVerificationCode(email);

      const {resend} = verifyEmailForm(page);
      await animationsSettled(page.locator('main'));
      const places = await watchPlaces(page.locator('h1'), page.locator('main button, main input'));
      await resend.click();

      await expect(page.getByText('New verification email sent')).toBeVisible();
      await expect(resend).toHaveText(/Resend in 5\ds$/);
      await expect(resend).toBeDisabled();
      expect(await places()).toHaveLength(1);
      expect(await EmailUtils.countEmailsByRecipient(email, 2)).toBe(2);
    });

    test('shows one error when a new code cannot be sent', async ({page}) => {
      await page.goto('/signup');
      await signupForm(page).signUp();
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await errorReply(page, '**/auth/signup/resend', {
        body: {statusCode: 500, message: 'Internal server error'},
      });

      await verifyEmailForm(page).resend.click();

      await expectSaidOnce(
        page,
        failureAtButton(page, "Couldn't send a new verification email. Try again."),
      );
      await expect(verifyEmailForm(page).resend).toBeEnabled();
    });

    test('the tab that signed up moves on once the link is confirmed in another tab', async ({
      page,
    }) => {
      await page.goto('/signup');
      const email = await signupForm(page).signUp();
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      const code = await EmailUtils.getVerificationCode(email);

      const linkTab = await page.context().newPage();
      await linkTab.goto(verifyEmailUrl({email, code}));
      await verifyEmailForm(linkTab).enterPassword(PASSWORD);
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
    await page.goto('/signup');
    const email = await signupForm(page).signUp();
    await expect(page).toHaveURL(/\/verify-email/);
    await expect(verifyEmailForm(page).heading).toBeVisible();
    await page.goto('/login');
    await loginForm(page).logIn(email, PASSWORD);
    await expect(page).toHaveURL(/\/verify-email/);
    await expect(verifyEmailForm(page).heading).toBeVisible();
    await expect(verifyEmailForm(page).signUpAgain).toBeVisible();

    const confirmed = await request.post(`${API_URL}/auth/signup/verify`, {
      data: {
        email,
        code: await EmailUtils.getVerificationCode(email),
        password: PASSWORD,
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
      test('should redirect to Home with "already been verified" toast for valid but incorrect params', async ({
        page,
        freshAccount: _account,
      }) => {
        await page.goto(verifyEmailUrl({email: EmailUtils.uniqueAddress(), code: '000000'}));

        await expect(page.getByText('Your email has already been verified')).toBeVisible();
        await home(page).arrived();
      });

      for (const {name, params} of invalidEmailVerifySearchParams) {
        test(`should redirect to Home with "already been verified" for ${name}`, async ({
          page,
          freshAccount: _account,
        }) => {
          await page.goto(verifyEmailUrl(params));
          await expect(page.getByText('Your email has already been verified')).toBeVisible();
          await home(page).arrived();
        });
      }
    });

    test.describe('Authenticated + Unverified', () => {
      for (const {name, params} of invalidEmailVerifySearchParams) {
        test(`should not navigate away from /verify-email for ${name}`, async ({
          page,
          unverifiedAccount: _account,
        }) => {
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

          await verifyEmailForm(otherPage).enterPassword(OTHER_PASSWORD);
          await expectSaidOnce(
            otherPage,
            otherPage.getByRole('alert').filter({
              hasText:
                'The code or password is wrong, or the code has expired. Check both, or ask for a new code.',
            }),
          );
          await expect(verifyEmailForm(otherPage).code).toBeFocused();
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
      await page.goto('/signup');
      const email = await signupForm(page).signUp();
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await page.goto('/login');
      await loginForm(page).logIn(email, PASSWORD);
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();

      await verifyEmailForm(page).signUpAgain.click();
      await page.waitForURL(/\/signup$/);
      await expect(signupForm(page).email).toBeVisible();
    });
  });
});
