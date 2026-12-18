import type {Account, BankConnection} from '@wisp/contracts';

import {UNVERIFIED_USER_AUTH_FILE, VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {
  API_URL,
  accountDeletion,
  expect,
  loginForm,
  profileSettings,
  securitySettings,
  settingsDialog,
  test,
  verifyEmailForm,
} from '../../fixtures';
import {fulfillJson, mockBankConnections} from '../../utils/api-mocks';
import {countAfterToasts} from '../../utils/toasts';

test.describe('auth errors during a session', () => {
  test.use({storageState: VERIFIED_USER_AUTH_FILE});

  test.beforeEach(async ({page}) => {
    const response = await page.request.get(`${API_URL}/bank-connections`);
    expect(response.status()).toBe(200);
    const connections = (await response.json()) as BankConnection[];
    await mockBankConnections(
      page,
      connections.map((connection) => ({...connection, status: 'EXPIRED'})),
    );
    const connectionsResponse = page.waitForResponse(`${API_URL}/bank-connections`);
    await page.goto('/transactions');
    await expect(page.getByText('Coffee shop')).toBeVisible();
    await (await connectionsResponse).finished();
  });

  test('redirects to login when the session expires mid-session', async ({page, context}) => {
    await context.clearCookies();
    const searchResponse = page.waitForResponse(
      (response) =>
        response.url().startsWith(`${API_URL}/bank-transactions?`) &&
        new URL(response.url()).searchParams.get('filter[search]') === 'coffee',
    );
    await page.getByTestId('bank-transactions-search').fill('coffee');
    expect((await searchResponse).status()).toBe(401);

    await expect(page.getByText('Your session has expired')).toBeVisible();
    await expect(page).toHaveURL('/login');
    await expect(loginForm(page).email).toBeVisible();
  });

  test('redirects to email verification when the API requires a verified email', async ({
    page,
    playwright,
  }) => {
    const unverified = await playwright.request.newContext({
      storageState: UNVERIFIED_USER_AUTH_FILE,
    });
    await page.route('**/bank-transactions?*', async (route) => {
      if (!['fetch', 'xhr'].includes(route.request().resourceType())) {
        await route.continue();
        return;
      }
      const refusal = await unverified.get(route.request().url());
      expect(refusal.status()).toBe(403);
      await fulfillJson(route, await refusal.json(), 403);
    });
    await page.route(`${API_URL}/accounts/me`, async (route) => {
      const account = (await (await route.fetch()).json()) as Account;
      await fulfillJson(route, {...account, isEmailVerified: false});
    });
    await page.getByTestId('bank-transactions-search').fill('coffee');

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
