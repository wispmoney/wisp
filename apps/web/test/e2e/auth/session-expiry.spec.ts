import type {Account, BankConnection} from '@wisp/contracts';

import {UNVERIFIED_USER_AUTH_FILE, VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {API_URL, expect, test} from '../../fixtures';
import {fulfillJson, mockBankConnections} from '../../utils/api-mocks';
import {countAfterToasts} from '../../utils/toasts';

test.describe('auth errors during a session', () => {
  test.use({storageState: VERIFIED_USER_AUTH_FILE});

  test.beforeEach(async ({page}) => {
    // Load the fixture before navigation so late banking responses cannot restore cleared cookies.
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
    // Finish the initial connection load before expiring the Wisp session.
    await (await connectionsResponse).finished();
  });

  test('redirects to login when the session expires mid-session', async ({
    page,
    context,
    loginPage,
  }) => {
    await context.clearCookies();
    const searchResponse = page.waitForResponse(
      (response) =>
        response.url().startsWith(`${API_URL}/bank-transactions?`) &&
        new URL(response.url()).searchParams.get('filter[search]') === 'coffee',
    );
    await page.getByTestId('bank-transactions-search').fill('coffee');
    expect((await searchResponse).status()).toBe(401);

    await expect(page.getByText('Your session has expired')).toBeVisible();
    await loginPage.expectToBeOnPage();
    await expect(loginPage.emailInput).toBeVisible();
  });

  test('redirects to email verification when the API requires a verified email', async ({
    page,
    playwright,
    verifyEmailPage,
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
    // The verification page moves on once the account reads as verified, which the seeded one is.
    await page.route(`${API_URL}/accounts/me`, async (route) => {
      const account = (await (await route.fetch()).json()) as Account;
      await fulfillJson(route, {...account, isEmailVerified: false});
    });
    await page.getByTestId('bank-transactions-search').fill('coffee');

    await expect(page.getByText('Email not verified', {exact: true})).toBeVisible();
    expect(await countAfterToasts(page, page.getByText('Email not verified', {exact: true}))).toBe(
      1,
    );
    await expect(page).toHaveURL(/\/verify-email$/);
    await expect(verifyEmailPage.pageTitle).toBeVisible();
    await unverified.dispose();
  });
});

test('redirects to login when the session expires before an email change is sent', async ({
  page,
  freshAccount,
  accountSettingsPage,
  homePage,
  loginPage,
}) => {
  // Finish the initial load before expiring the session so late responses cannot restore cookies.
  const connectionsResponse = page.waitForResponse(`${API_URL}/bank-connections`);
  await accountSettingsPage.navigate();
  await expect(homePage.accountEmail).toHaveText(freshAccount.email);
  await (await connectionsResponse).finished();

  await accountSettingsPage.changeEmailButton.click();
  await accountSettingsPage.newEmailInput.fill('new-user@example.com');
  await accountSettingsPage.emailChangePasswordInput.fill(freshAccount.password);
  await page.context().clearCookies();
  const requestResponse = page.waitForResponse(`${API_URL}/auth/change-email/request`);
  await accountSettingsPage.sendVerificationLinkButton.click();
  expect((await requestResponse).status()).toBe(401);

  await expect(page.getByText('Your session has expired')).toBeVisible();
  await loginPage.expectToBeOnPage();
});

test('redirects to login when the session expires before a password change is sent', async ({
  page,
  freshAccount,
  securitySettingsPage,
  loginPage,
}) => {
  // Finish the initial load before expiring the session so late responses cannot restore cookies.
  const initialResponses = [
    `${API_URL}/bank-connections`,
    `${API_URL}/auth/sessions`,
    `${API_URL}/accounts/me`,
  ].map((url) => page.waitForResponse(url));
  await securitySettingsPage.navigate();
  for (const response of initialResponses) await (await response).finished();

  await page.context().clearCookies();
  const changeResponse = page.waitForResponse(`${API_URL}/auth/change-password`);
  await securitySettingsPage.changePassword(freshAccount.password, 'newSecurePassword123');
  expect((await changeResponse).status()).toBe(401);

  await expect(page.getByText('Your session has expired')).toBeVisible();
  await loginPage.expectToBeOnPage();
});

test('redirects to login when the session expires before an account deletion is sent', async ({
  page,
  freshAccount,
  accountSettingsPage,
  homePage,
  loginPage,
}) => {
  // Finish the initial load before expiring the session so late responses cannot restore cookies.
  const connectionsResponse = page.waitForResponse(`${API_URL}/bank-connections`);
  await accountSettingsPage.navigateToYourData();
  await expect(homePage.sidebar).toBeVisible();
  await (await connectionsResponse).finished();

  await accountSettingsPage.deleteAccountButton.click();
  await accountSettingsPage.deletePasswordInput.fill(freshAccount.password);
  await page.context().clearCookies();
  const deleteResponse = page.waitForResponse(
    (response) =>
      response.request().method() === 'DELETE' && response.url() === `${API_URL}/accounts/me`,
  );
  await accountSettingsPage.deleteConfirmButton.click();
  expect((await deleteResponse).status()).toBe(401);

  await expect(page.getByText('Your session has expired')).toBeVisible();
  await loginPage.expectToBeOnPage();
});
