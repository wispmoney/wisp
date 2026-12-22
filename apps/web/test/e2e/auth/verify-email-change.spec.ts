import {UNKNOWN_TOKEN} from '../../data/auth.data';
import {invalidEmailChangeVerifySearchParams} from '../../data/verify-email-change-params.data';
import {
  createVerifiedAccount,
  expect,
  home,
  loginForm,
  test,
  verifyEmailForm,
} from '../../fixtures';
import {EmailUtils} from '../../utils/email-utils';
import {withSearchParams} from '../../utils/url';

const verifyEmailChangeUrl = (params: object) => withSearchParams('/verify-email-change', params);

test.describe('Email Change Verification', () => {
  test.describe('Invalid search params', () => {
    test.describe('Authenticated + Verified', () => {
      test('should redirect to Account settings with "Invalid or expired verification link" for valid but incorrect params', async ({
        page,
        freshAccount: _account,
      }) => {
        await page.goto(
          verifyEmailChangeUrl({email: EmailUtils.uniqueAddress(), token: UNKNOWN_TOKEN}),
        );

        await expect(
          page.getByText("This verification link doesn't work or has expired"),
        ).toBeVisible();
        await expect(
          page.getByText('Change your email again in Settings › Profile to get a new link.'),
        ).toBeVisible();
        await expect(page).toHaveURL('/settings/profile');
      });

      for (const {name, params} of invalidEmailChangeVerifySearchParams) {
        test(`should redirect to Home and show "Invalid verification link" with ${name}`, async ({
          page,
          freshAccount: _account,
        }) => {
          await page.goto(verifyEmailChangeUrl(params));
          await home(page).arrived();
          await expect(page.getByText('This verification link is invalid.')).toBeVisible();
        });
      }
    });

    test.describe('Authenticated + Unverified', () => {
      for (const {name, params} of invalidEmailChangeVerifySearchParams) {
        test(`should not navigate away from /verify-email for ${name}`, async ({
          page,
          unverifiedAccount: _account,
        }) => {
          await page.goto(verifyEmailChangeUrl(params));
          await expect(page).toHaveURL(/\/verify-email/);
          await expect(verifyEmailForm(page).heading).toBeVisible();
        });
      }
    });

    test.describe('Unauthenticated', () => {
      test('should ask to log in and keep the link to resume afterwards', async ({page}) => {
        const params = {
          email: EmailUtils.uniqueAddress().toLowerCase(),
          token: UNKNOWN_TOKEN,
        };
        await page.goto(verifyEmailChangeUrl(params));

        await expect(page.getByText('Log in to finish changing your email.')).toBeVisible();
        await expect(page).toHaveURL((url) => url.pathname === '/login');
        const redirect = new URL(page.url()).searchParams.get('redirect');
        expect(redirect).toBe(verifyEmailChangeUrl(params));
      });

      test('should ignore an off-site redirect after login', async ({page}) => {
        const account = await createVerifiedAccount(page.request);
        await page.context().clearCookies();

        await page.goto('/login?redirect=%2F%2Fevil.example%2Fsteal');
        await loginForm(page).email.fill(account.email);
        await loginForm(page).password.fill(account.password);
        await loginForm(page).submit.click();

        await expect(page).toHaveURL('/');
      });

      for (const {name, params} of invalidEmailChangeVerifySearchParams) {
        test(`should redirect to Login and show "Invalid verification link" with ${name}`, async ({
          page,
        }) => {
          await page.goto(verifyEmailChangeUrl(params));
          await expect(page).toHaveURL('/login');
          await expect(loginForm(page).email).toBeVisible();
          await expect(page.getByText('This verification link is invalid.')).toBeVisible();
        });
      }
    });
  });
});
