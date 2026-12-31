import type {ErrorResponse, SignUpErrorCode} from '@wisp/contracts';

import {OTHER_PASSWORD, PASSWORD} from '../../data/auth.data';
import {
  addDataPage,
  createVerifiedAccount,
  expect,
  home,
  loginForm,
  preferencesSettings,
  sidebar,
  signupForm,
  test,
  verifyEmailForm,
} from '../../fixtures';
import {expectSaidOnce, expectUnrecognizedFailures} from '../../utils/access-pages';
import {expectAccessible} from '../../utils/accessibility';
import {errorReply} from '../../utils/api-mocks';
import {EmailUtils} from '../../utils/email-utils';
import {LOGIN_PAGE} from '../../utils/url';

test.describe('Signup on a touch screen', () => {
  test.use({hasTouch: true, isMobile: true});

  test('every corner of a link opens that link, from 320 to 412px', async ({page}) => {
    await page.goto('/signup');
    await expect(signupForm(page).logIn).toBeVisible();
    await page.evaluate(() => document.fonts.ready);
    for (const width of [320, 340, 360, 375, 390, 412]) {
      await page.setViewportSize({width, height: 844});
      const wrong = await page.locator('main p a').evaluateAll((links) =>
        links.flatMap((link) => {
          link.scrollIntoView({block: 'center'});
          const words = document.createRange();
          words.selectNodeContents(link);
          return [...words.getClientRects()].flatMap(({left, right, top, bottom}) =>
            [left + 1, right - 1].flatMap((x) =>
              [top + 1, bottom - 1].flatMap((y) => {
                const pressed = document.elementFromPoint(x, y)?.closest('a');
                return pressed === link ? [] : `${link.textContent} → ${pressed?.textContent}`;
              }),
            ),
          );
        }),
      );
      expect(wrong, `${width}px`).toEqual([]);
    }
  });
});

test.describe('Signup', () => {
  test.beforeEach(async ({page}) => {
    await page.goto('/signup');
  });

  test.describe('Successful signup flow', () => {
    test('signs up with an email and password alone from a link with a source tag, goes back to fix the address and confirms it with the code', async ({
      page,
    }) => {
      test.slow();
      const sourceTag = 'ref=example-newsletter&referrer=news.example.com';
      await page.goto(`/accounts?${sourceTag}`);
      await expect(page).toHaveURL(`/login?${sourceTag}`);
      await loginForm(page).signUp.click();
      await expect(page).toHaveURL(`/signup?${sourceTag}`);
      await expect(signupForm(page).logIn).toHaveAttribute('href', `/login?${sourceTag}`);
      const kept = JSON.stringify([
        await page.context().cookies(),
        await page.evaluate(() => [{...localStorage}, {...sessionStorage}]),
      ]);
      expect(kept).not.toContain('example-newsletter');
      expect(kept).not.toContain('news.example.com');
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
        referrer: 'news.example.com',
      });

      await expect(page).toHaveURL(/\/verify-email/);

      await expect(verifyEmailForm(page).heading).toBeVisible();
      await expect(verifyEmailForm(page).sentTo(mistyped.toLowerCase())).toBeVisible();
      await expect(verifyEmailForm(page).password).toHaveCount(0);
      await expectAccessible(page);
      await verifyEmailForm(page).signUpAgainLink.click();
      await expect(page).toHaveURL(/\/signup/);
      const corrected = await signupForm(page).signUp({password: OTHER_PASSWORD});
      await expect(verifyEmailForm(page).sentTo(corrected.toLowerCase())).toBeVisible();

      const code = await EmailUtils.getVerificationCode(corrected);
      await expect(verifyEmailForm(page).verify).toBeDisabled();
      await verifyEmailForm(page).enterCode(` ${code.slice(0, 3)} ${code.slice(3)} `);

      await addDataPage(page).setupArrived();
      await expectAccessible(page);
      await addDataPage(page).skip.click();
      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/preferences$/);
      await expect(preferencesSettings(page).timeZone).toBeVisible();
    });

    test('confirms from the emailed link with the sign-up password and lands on home', async ({
      page,
    }) => {
      const email = await signupForm(page).signUp();

      await expect(page).toHaveURL(/\/verify-email/);

      await expect(verifyEmailForm(page).heading).toBeVisible();
      const message = await EmailUtils.findEmailByRecipient(email);
      const verificationLink = EmailUtils.extractOnboardingVerifyEmailLink(message?.Text);
      await page.goto(verificationLink);
      await expect(page).toHaveURL(/\/verify-email/);
      await expect(verifyEmailForm(page).heading).toBeVisible();
      await expectAccessible(page);
      await verifyEmailForm(page).enterPassword(PASSWORD);

      await addDataPage(page).setupArrived();
      await addDataPage(page).skip.click();
      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/preferences$/);
      await expect(preferencesSettings(page).timeZone).toBeVisible();

      await page.goto(verificationLink);
      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/preferences$/);
      await expect(preferencesSettings(page).timeZone).toBeVisible();
      await expect(page.getByText('Your email is already confirmed.')).toBeVisible();
    });

    test('should redirect to login on link click', async ({page}) => {
      await signupForm(page).logIn.click();
      await expect(page).toHaveURL(LOGIN_PAGE);
    });
  });

  test('says sign-ups are paused for today and keeps the form', async ({page}) => {
    await errorReply(page, '**/auth/signup', {
      method: 'POST',
      status: 503,
      body: {
        statusCode: 503,
        message: 'Sign-ups are paused for today. Try again tomorrow.',
        code: 'sign_up_paused',
      } satisfies ErrorResponse<SignUpErrorCode>,
    });

    const email = await signupForm(page).signUp();

    await expectSaidOnce(
      page,
      page.getByRole('status').filter({
        hasText: 'Sign-ups are paused for today. Try again tomorrow.',
      }),
    );
    await expectAccessible(page);
    await expect(signupForm(page).email).toHaveValue(email);
    await expect(page).toHaveURL(/\/signup/);
  });

  test('a failure the form does not recognize shows one line at the button, and a closed door says sign-up is not open yet', async ({
    page,
  }) => {
    const form = signupForm(page);
    await form.email.fill('user@example.com');
    await form.password.fill('example-password');
    const places = await expectUnrecognizedFailures(
      page,
      {
        url: '**/auth/signup',
        send: () => form.submit.click(),
        button: form.submit,
        message: "Couldn't create your account. Try again.",
        fields: [form.email, form.password],
      },
      "Sign-up isn't open yet.",
    );
    expect(places).toHaveLength(1);
  });

  test.describe('Signup (Authenticated)', () => {
    test('should redirect to home if a logged in user navigates to /signup', async ({
      page,
      freshAccount: _account,
    }) => {
      await page.goto('/signup');
      await home(page).arrived();
      await sidebar(page).settings.click();
      await expect(page).toHaveURL(/\/settings\/preferences$/);
      await expect(preferencesSettings(page).timeZone).toBeVisible();

      expect(page.url()).not.toContain('/signup');
    });
  });

  test.describe('Validation errors', () => {
    test("an address that already has an account gets the same 'check your email' screen", async ({
      page,
      request,
    }) => {
      const {email} = await createVerifiedAccount(request);
      await signupForm(page).signUp({email, password: OTHER_PASSWORD});

      await expect(page).toHaveURL(/\/verify-email/);

      await expect(verifyEmailForm(page).heading).toBeVisible();
      await expect(verifyEmailForm(page).sentTo(email)).toBeVisible();
      await expect(page.getByText(/already in use/i)).toHaveCount(0);
    });

    test('refuses a disposable address at the email field', async ({page}) => {
      await signupForm(page).signUp({email: 'someone@yopmail.com'});

      await expect(signupForm(page).email).toBeFocused();
      await expect(signupForm(page).email).toHaveAccessibleDescription(
        "That's a disposable address. Use one you'll keep.",
      );
      await expect(page).toHaveURL(/\/signup/);
    });

    test('should show a required error for each empty field', async ({page}) => {
      await signupForm(page).submit.click();
      await expect(page.getByText('Enter your email address.')).toBeVisible();
      await expect(page.getByText('Enter your password.')).toBeVisible();
    });

    for (const {name, field, value, error} of [
      {
        name: 'password too short',
        field: 'password',
        value: '123',
        error: 'Use at least 8 characters.',
      },
      {
        name: 'password too long',
        field: 'password',
        value: 'a'.repeat(256),
        error: 'Use 255 characters or fewer.',
      },
      {
        name: 'invalid email format',
        field: 'email',
        value: 'invalid-email',
        error: 'Enter an email address, such as user@example.com.',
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
