import type {Page, Request} from '@playwright/test';
import type {Account, CodedErrorResponse, EMAIL_NOT_VERIFIED_CODE} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountDeletion,
  createUnverifiedAccount,
  expect,
  loginForm,
  profileSettings,
  securitySettings,
  settingsDialog,
  test,
  verifyEmailForm,
} from '../../fixtures';
import {fulfillJson, stackSetting} from '../../utils/api-mocks';
import {countAfterToasts} from '../../utils/toasts';

function apiQuietAfterBankRefresh(page: Page) {
  let refreshed = false;
  let inFlight = 0;
  let lastActivity = Date.now();
  const track = (change: number) => (request: Request) => {
    if (!request.url().startsWith(API_URL)) return;
    if (/\/bank-connections\/[^/]+\/refresh$/.test(request.url())) refreshed = true;
    inFlight += change;
    lastActivity = Date.now();
  };
  page.on('request', track(1));
  page.on('requestfinished', track(-1));
  page.on('requestfailed', track(-1));
  return () => refreshed && inFlight === 0 && Date.now() - lastActivity >= 500;
}

test.describe('auth errors during a session', () => {
  test.beforeEach(async ({page, bankData}) => {
    await bankData({
      accounts: [
        {
          transactions: [{amount: '-3.40', bookingDate: '2026-08-24', description: 'Coffee shop'}],
        },
      ],
    });
    const settled = apiQuietAfterBankRefresh(page);
    await page.goto('/transactions');
    await expect(page.getByText('Coffee shop')).toBeVisible();
    await expect.poll(settled).toBe(true);
  });

  test('redirects to login when the session expires mid-session', async ({page, context}) => {
    await context.clearCookies();
    const searchResponse = page.waitForResponse(
      (response) =>
        response.url().startsWith(`${API_URL}/bank-transactions?`) &&
        new URL(response.url()).searchParams.get('filter[search]') === 'coffee',
    );
    await page.getByRole('searchbox', {name: 'Search transactions'}).fill('coffee');
    expect((await searchResponse).status()).toBe(401);

    await expect(page.getByText('Your session has expired')).toBeVisible();
    await expect(page).toHaveURL('/login');
    await expect(loginForm(page).email).toBeVisible();
  });

  test('redirects to email verification when the API requires a verified email', async ({
    page,
    playwright,
  }) => {
    const unverified = await playwright.request.newContext();
    const account = await createUnverifiedAccount(unverified);
    const login = await unverified.post(`${API_URL}/auth/login`, {
      data: {email: account.email, password: account.password},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(login.status()).toBe(200);
    await stackSetting(page, '**/bank-transactions?*', async (route) => {
      const refusal = await unverified.get(route.request().url());
      expect(refusal.status()).toBe(403);
      await fulfillJson<CodedErrorResponse<typeof EMAIL_NOT_VERIFIED_CODE>>(
        route,
        (await refusal.json()) as CodedErrorResponse<typeof EMAIL_NOT_VERIFIED_CODE>,
        403,
      );
    });
    await stackSetting(page, `${API_URL}/accounts/me`, async (route) => {
      const current = (await (await route.fetch()).json()) as Account;
      await fulfillJson<Account>(route, {...current, isEmailVerified: false});
    });
    await page.getByRole('searchbox', {name: 'Search transactions'}).fill('coffee');

    const prompt = page.getByText('Email not verified', {exact: true});
    await expect(prompt).toBeVisible();
    expect(await countAfterToasts(page, prompt)).toBe(1);
    await expect(page).toHaveURL(/\/verify-email$/);
    await expect(verifyEmailForm(page).heading).toBeVisible();
    await unverified.dispose();
  });
});

test('redirects to login when the session expires before an email change is sent', async ({
  page,
  freshAccount,
}) => {
  const connectionsResponse = page.waitForResponse(`${API_URL}/bank-connections`);
  await page.goto('/settings/profile');
  await expect(profileSettings(page).email).toContainText(freshAccount.email);
  await (await connectionsResponse).finished();

  await profileSettings(page).changeEmail.click();
  await profileSettings(page).newEmail.fill('new-user@example.com');
  await profileSettings(page).currentPassword.fill(freshAccount.password);
  await page.context().clearCookies();
  const requestResponse = page.waitForResponse(`${API_URL}/auth/change-email/request`);
  await profileSettings(page).sendLink.click();
  expect((await requestResponse).status()).toBe(401);

  await expect(page.getByText('Your session has expired')).toBeVisible();
  await expect(page).toHaveURL('/login');
  await expect(loginForm(page).email).toBeVisible();
});

test('redirects to login when the session expires before a password change is sent', async ({
  page,
  freshAccount,
}) => {
  const initialResponses = [
    `${API_URL}/bank-connections`,
    `${API_URL}/auth/sessions`,
    `${API_URL}/accounts/me`,
  ].map((url) => page.waitForResponse(url));
  await page.goto('/settings/security');
  for (const response of initialResponses) await (await response).finished();

  await page.context().clearCookies();
  const changeResponse = page.waitForResponse(`${API_URL}/auth/change-password`);
  await securitySettings(page).changePasswordTo(freshAccount.password, 'newSecurePassword123');
  expect((await changeResponse).status()).toBe(401);

  await expect(page.getByText('Your session has expired')).toBeVisible();
  await expect(page).toHaveURL('/login');
  await expect(loginForm(page).email).toBeVisible();
});

test('redirects to login when the session expires before an account deletion is sent', async ({
  page,
  freshAccount,
}) => {
  const connectionsResponse = page.waitForResponse(`${API_URL}/bank-connections`);
  await page.goto('/settings/data');
  await expect(settingsDialog(page).root).toBeVisible();
  await (await connectionsResponse).finished();

  await accountDeletion(page).open.click();
  await accountDeletion(page).password.fill(freshAccount.password);
  await page.context().clearCookies();
  const deleteResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' && response.url() === `${API_URL}/accounts/me`,
  );
  await accountDeletion(page).confirm.click();
  expect((await deleteResponse).status()).toBe(401);

  await expect(page.getByText('Your session has expired')).toBeVisible();
  await expect(page).toHaveURL('/login');
  await expect(loginForm(page).email).toBeVisible();
});
