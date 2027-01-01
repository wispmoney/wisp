import type {Page, Request} from '@playwright/test';
import type {
  Account,
  EMAIL_NOT_VERIFIED_CODE,
  ErrorResponse,
  TestBankDataRequest,
} from '@wisp/contracts';

import {
  API_URL,
  APP_ORIGIN_HEADERS,
  type TestAccount,
  accountDeletion,
  createUnverifiedAccount,
  createVerifiedAccount,
  expect,
  home,
  loginForm,
  loginSettings,
  settingsDialog,
  signupForm,
  test,
  transactionDetails,
  transactionList,
  verifyEmailForm,
} from '../../fixtures';
import {fulfillError, fulfillJson, holdRequests, stackSetting} from '../../utils/api-mocks';
import {
  SAVED_DATA_KEY,
  type SavedData,
  logOutOnServer,
  readSavedData,
  refocus,
} from '../../utils/saved-data';
import {countAfterToasts} from '../../utils/toasts';
import {LOGIN_PAGE} from '../../utils/url';

const COFFEE: TestBankDataRequest = {
  accounts: [
    {transactions: [{amount: '-3.40', bookingDate: '2026-08-24', description: 'Coffee shop'}]},
  ],
};

const isApiRequest = (request: Request) => request.url().startsWith(API_URL);

async function endSessionWithNothingOnItsWay(
  page: Page,
  {sent, open}: {sent: Set<Request>; open: Request[]},
  answered: (url: URL) => boolean = () => false,
) {
  const release = await holdRequests(page, `${API_URL}/**`, {
    when: (request) => !answered(new URL(request.url())),
  });
  await expect
    .poll(() => {
      const held = new Set([...open, ...release.held]);
      return [...sent].filter((request) => !held.has(request)).length;
    })
    .toBe(0);
  expect((await logOutOnServer(page)).status()).toBe(204);
  return release;
}

const holdOpenRead = (page: Page) =>
  holdRequests(page, `${API_URL}/bank-connections`, {
    then: (route) => fulfillError(route, 401, 'Unauthorized'),
    times: 1,
  });
type HeldRead = Awaited<ReturnType<typeof holdOpenRead>>;

const isCoffeeSearch = (url: URL) =>
  url.pathname.endsWith('/bank-transactions') &&
  url.searchParams.get('filter[search]') === 'coffee';

test.describe('a session that ends while a read is still open', () => {
  // Playwright: page.route never sees what a service worker serves.
  test.use({serviceWorkers: 'block'});

  const EXPIRED = 'You were logged out';
  let sent: Set<Request>;
  let refuseOpenRead: HeldRead;

  test.beforeEach(async ({page, bankData}) => {
    await bankData(COFFEE);
    sent = new Set();
    page.on('request', (request) => isApiRequest(request) && sent.add(request));
    page.on('requestfinished', (request) => sent.delete(request));
    page.on('requestfailed', (request) => sent.delete(request));
    refuseOpenRead = await holdOpenRead(page);
    await page.goto('/transactions');
    await expect(page.getByText('Coffee shop')).toBeVisible();
    await expect.poll(() => refuseOpenRead.held.length).toBeGreaterThan(0);
  });

  const expectLoggedOutOnce = async (page: Page) => {
    await expect(page.getByText(EXPIRED)).toBeVisible();
    await expect(page).toHaveURL('/login');
    await expect(loginForm(page).email).toBeVisible();
    expect(await countAfterToasts(page, page.getByText(EXPIRED))).toBe(1);
  };

  test('a search answered "not logged in" leads to login once, whatever the open read answers later', async ({
    page,
  }) => {
    const release = await endSessionWithNothingOnItsWay(
      page,
      {sent, open: refuseOpenRead.held},
      isCoffeeSearch,
    );
    try {
      await transactionList(page).search.fill('coffee');
      await expectLoggedOutOnce(page);
      refuseOpenRead();
    } finally {
      release();
    }
    await expect.poll(() => sent.size).toBe(0);
    await expectLoggedOutOnce(page);
  });

  test('the open read answered "not logged in" leads to login by itself', async ({page}) => {
    await endSessionWithNothingOnItsWay(page, {sent, open: refuseOpenRead.held});
    refuseOpenRead();
    await expectLoggedOutOnce(page);
  });
});

test.describe('logging in again after the session expired', () => {
  test.use({serviceWorkers: 'block'});

  const openTransaction = async (page: Page, id: string) => {
    await page.goto(`/transactions?search=coffee&transactionId=${id}`);
    await expect(transactionDetails(page).heading('Coffee shop')).toBeVisible();
    await expect(transactionList(page).search).toHaveValue('coffee');
    await expect.poll(() => readSavedData(page)).not.toBe(null);
    return page.url();
  };
  const expire = async (page: Page) => {
    expect((await logOutOnServer(page)).status()).toBe(204);
    await page.reload();
    await expect(loginForm(page).email).toBeVisible();
    await expect(page).toHaveURL('/login');
  };

  const ageSavedDataOnLoad = (page: Page) =>
    page.addInitScript((key) => {
      const DAY_AND_AN_HOUR = 25 * 60 * 60 * 1000;
      const saved = JSON.parse(localStorage.getItem(key) ?? 'null') as SavedData | null;
      if (!saved) return;
      saved.timestamp -= DAY_AND_AN_HOUR;
      for (const {state} of saved.clientState.queries) state.dataUpdatedAt -= DAY_AND_AN_HOUR;
      localStorage.setItem(key, JSON.stringify(saved));
    }, SAVED_DATA_KEY);

  test('the same person is back on the page they were on, with its search and open transaction', async ({
    page,
    freshAccount,
    bankData,
  }) => {
    test.slow();
    const {bankAccounts} = await bankData(COFFEE);
    const refuseOpenRead = await holdOpenRead(page);
    const address = await openTransaction(page, bankAccounts[0].transactionIds[0]);
    await expect.poll(() => refuseOpenRead.held.length).toBe(1);
    await transactionDetails(page).close.click();
    await transactionList(page).search.fill('coffee shop');
    await expect(page).toHaveURL(/search=coffee(%20|\+)shop/);

    refuseOpenRead();
    await expect(page.getByText('You were logged out')).toBeVisible();
    await expect(page).toHaveURL('/login');
    await loginForm(page).submitWith(freshAccount.email, freshAccount.password);
    await expect(transactionList(page).search).toHaveValue('coffee shop');
    await expect(transactionList(page).rows).toHaveCount(1);

    const returnsAfterReload = async (savedData: string) => {
      await openTransaction(page, bankAccounts[0].transactionIds[0]);
      await expire(page);
      await loginForm(page).signUp.click();
      await signupForm(page).logIn.click();
      await loginForm(page).submitWith(freshAccount.email, freshAccount.password);
      await expect(transactionDetails(page).heading('Coffee shop'), savedData).toBeVisible();
      await expect(transactionList(page).search).toHaveValue('coffee');
      await expect(page).toHaveURL(address);
      await transactionDetails(page).close.click();
      await expect(page).toHaveURL('/transactions?search=coffee');
      await expect(transactionList(page).rows).toHaveCount(1);
    };
    await returnsAfterReload('with recent saved data');
    await ageSavedDataOnLoad(page);
    await returnsAfterReload('with saved data past its limit');

    await settingsDialog(page).logOut();
    await loginForm(page).submitWith(freshAccount.email, freshAccount.password);
    await home(page).arrived();
  });

  for (const {from, address} of [
    {from: '/settings/preferences', address: '/settings/login?form=change-password'},
    {from: '/transactions', address: '/settings/login?form=change-password'},
    {from: '/transactions', address: '/trends'},
  ])
    test(`${address}, opened on the login page that took the place of ${from}, opens after logging in again`, async ({
      page,
      freshAccount,
    }) => {
      await page.goto(from);
      await expect(
        from === '/transactions'
          ? transactionList(page).title
          : settingsDialog(page).title('Preferences'),
      ).toBeVisible();
      await expect.poll(() => readSavedData(page)).not.toBe(null);
      await expire(page);
      await page.goto(address);
      await expect(page).toHaveURL(LOGIN_PAGE);
      await loginForm(page).submitWith(freshAccount.email, freshAccount.password);
      await expect(page).toHaveURL(address);
      await expect(
        address === '/trends'
          ? page.getByRole('heading', {level: 1, name: 'Trends'})
          : settingsDialog(page).form('Change password'),
      ).toBeVisible();
    });

  for (const {where, logIn} of [
    {
      where: 'there',
      logIn: (page: Page, {email, password}: TestAccount) =>
        loginForm(page).submitWith(email, password),
    },
    {
      where: 'from another tab',
      logIn: async (page: Page, {email, password}: TestAccount) => {
        const tab = await page.context().newPage();
        await loginForm(tab).logIn(email, password);
        await home(tab).arrived();
        await refocus(page);
      },
    },
  ])
    test(`someone else who logs in ${where} gets Home, and nothing stays of the page before`, async ({
      page,
      request,
      bankData,
    }) => {
      const other = await createVerifiedAccount(request);
      const {bankAccounts} = await bankData(COFFEE);
      await page.goto('/transactions?search=coffee');
      await settingsDialog(page).open();
      await openTransaction(page, bankAccounts[0].transactionIds[0]);
      await expire(page);
      await page.goto('/transactions?search=coffee');
      await expect(page).toHaveURL(LOGIN_PAGE);
      await logIn(page, other);
      await home(page).arrived();
      await expect(page).toHaveURL('/');
      expect(
        await page.evaluate(() => JSON.stringify([{...localStorage}, {...sessionStorage}])),
      ).not.toContain('coffee');
    });

  test('a tab left on one account’s page, opened again after another account’s session ended, opens Home for that other account', async ({
    page,
    context,
    request,
    freshAccount: _account,
  }) => {
    const other = await createVerifiedAccount(request);
    const address = '/transactions?search=coffee';
    await page.goto(address);
    await expect(transactionList(page).search).toHaveValue('coffee');
    await page.goto('about:blank');
    const tab = await context.newPage();
    await tab.goto('/');
    await settingsDialog(tab).logOut();
    await loginForm(tab).submitWith(other.email, other.password);
    await home(tab).arrived();
    await expect.poll(async () => JSON.stringify(await readSavedData(tab))).toContain(other.email);
    expect((await logOutOnServer(tab)).status()).toBe(204);

    await page.goto(address);
    await expect(page).toHaveURL(LOGIN_PAGE);
    await loginForm(page).submitWith(other.email, other.password);
    await home(page).arrived();
    await expect(page).toHaveURL('/');
  });

  test('someone else who logs in where a Settings form was open gets that Settings page, without the form', async ({
    page,
    request,
    freshAccount: _account,
  }) => {
    const other = await createVerifiedAccount(request);
    await page.goto('/settings/login?form=change-email');
    await expect(loginSettings(page).emailForm).toBeVisible();
    await expire(page);
    await loginForm(page).submitWith(other.email, other.password);
    await expect(settingsDialog(page).root).toContainText(other.email);
    await expect(page).toHaveURL('/settings/login');
  });

  test('a tab that another tab logged out returns to its own page', async ({
    page,
    context,
    freshAccount,
  }) => {
    await page.goto('/transactions');
    await expect(transactionList(page).title).toBeVisible();
    await expect.poll(() => readSavedData(page)).not.toBe(null);
    const other = await context.newPage();
    await other.goto('/settings/login');
    await expect(settingsDialog(other).root).toBeVisible();

    await expire(page);
    await expect(other).toHaveURL('/login');
    await loginForm(other).submitWith(freshAccount.email, freshAccount.password);
    await expect(settingsDialog(other).root).toBeVisible();
    await expect(other).toHaveURL('/settings/login');
  });
});

test.describe('an unverified email reported during a session', () => {
  test.beforeEach(async ({page, bankData}) => {
    await bankData(COFFEE);
    await page.goto('/transactions');
    await expect(page.getByText('Coffee shop')).toBeVisible();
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
      await fulfillJson<ErrorResponse<typeof EMAIL_NOT_VERIFIED_CODE>>(
        route,
        (await refusal.json()) as ErrorResponse<typeof EMAIL_NOT_VERIFIED_CODE>,
        403,
      );
    });
    await stackSetting(page, `${API_URL}/accounts/me`, async (route) => {
      const current = (await (await route.fetch()).json()) as Account;
      await fulfillJson<Account>(route, {...current, isEmailVerified: false});
    });
    await page.getByRole('searchbox', {name: 'Search transactions'}).fill('coffee');

    const prompt = page.getByText("Your email isn't confirmed yet", {exact: true});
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
  await page.goto('/settings/login');
  await expect(loginSettings(page).email).toContainText(freshAccount.email);
  await (await connectionsResponse).finished();

  await loginSettings(page).changeEmail.click();
  await loginSettings(page).newEmail.fill('new-user@example.com');
  await loginSettings(page).emailPassword.fill(freshAccount.password);
  await page.context().clearCookies();
  const requestResponse = page.waitForResponse(`${API_URL}/auth/change-email/request`);
  await loginSettings(page).sendLink.click();
  expect((await requestResponse).status()).toBe(401);

  await expect(page.getByText('You were logged out')).toBeVisible();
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
  await page.goto('/settings/login');
  for (const response of initialResponses) await (await response).finished();

  await loginSettings(page).changePassword.click();
  await loginSettings(page).currentPassword.fill(freshAccount.password);
  await loginSettings(page).newPassword.fill('newSecurePassword123');
  await page.context().clearCookies();
  const changeResponse = page.waitForResponse(`${API_URL}/auth/change-password`);
  await loginSettings(page).confirmPassword.click();
  expect((await changeResponse).status()).toBe(401);

  await expect(page.getByText('You were logged out')).toBeVisible();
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

  await expect(page.getByText('You were logged out')).toBeVisible();
  await expect(page).toHaveURL('/login');
  await expect(loginForm(page).email).toBeVisible();
});
