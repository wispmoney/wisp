import type {Page, Request, Route} from '@playwright/test';
import type {BankConnection} from '@wisp/contracts';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {
  HOME_CONNECTION,
  HOME_NOW,
  USUAL_SPENDING,
  homeHistory,
  mockHomeHistory,
} from '../../data/home-history.data';
import {API_URL, createVerifiedAccount, expect, test} from '../../fixtures';
import {HomePage} from '../../pages/home.page';
import {LoginPage} from '../../pages/login.page';
import {SecuritySettingsPage} from '../../pages/security-settings.page';
import {SignupPage} from '../../pages/signup.page';
import {
  SETTLED_REPORTING_CURRENCY,
  fulfillJson,
  mockBankConnections,
  mockJson,
  routeBankConnectionsApi,
  transformBankConnections,
} from '../../utils/api-mocks';
import {expectNoHorizontalOverflow} from '../../utils/layout';
import {overSettings, settingsDialog} from '../../utils/settings';
import {countAfterToasts} from '../../utils/toasts';
import {openTransactionFilter} from '../../utils/transaction-filters';

function logOutOnServer(page: Page) {
  return page.request.post(`${API_URL}/auth/logout`, {
    headers: {Origin: new URL(page.url()).origin},
  });
}

const CACHE_KEY = 'wisp-offline-cache';
type SavedCache = {
  timestamp: number;
  clientState: {queries: {queryKey: string[]; state: {dataUpdatedAt: number}}[]};
};
const readCache = (page: Page) =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? 'null') as SavedCache | null,
    CACHE_KEY,
  );
const savedStatus = (page: Page) => page.locator('[role="status"]:visible', {hasText: /^Offline/});
const unreachableHeading = (page: Page) => page.getByRole('heading', {name: "Can't reach Wisp"});
const serverSessionStatus = async (page: Page) =>
  (await page.request.get(`${API_URL}/accounts/me`)).status();
const waitForOfflineShell = (page: Page) =>
  expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
/** Playwright: `clock.runFor` needs `clock.install()` before the page loads. */
const flushPersistence = (page: Page) => page.clock.runFor(1000);
const logoutLocks = (page: Page) =>
  page.evaluate(async () => {
    const {held = [], pending = []} = await navigator.locks.query();
    const count = (locks: LockInfo[]) => locks.filter(({name}) => name === 'wisp-logout').length;
    return {held: count(held), pending: count(pending)};
  });
const nameSaveOutcome = (page: Page) =>
  page.getByText(/^(Name saved\.|Couldn't save your name\. Try again\.)$/);

const refocus = (page: Page) =>
  page.evaluate(() => {
    for (const state of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', {value: state, configurable: true});
      window.dispatchEvent(new Event('visibilitychange'));
    }
  });

function withSecondAccount(connections: BankConnection[]) {
  const [first] = connections;
  first.bankAccounts = [
    ...first.bankAccounts,
    {
      ...first.bankAccounts[0],
      id: '00000000-0000-4000-8000-000000000097',
      name: 'Secondary account',
      alias: 'Secondary spending',
    },
  ];
  return connections;
}

async function saveTransactions(page: Page) {
  await page.goto('/transactions');
  await expect(page.getByText('Coffee shop')).toBeVisible();
  await waitForOfflineShell(page);
  await expect
    .poll(() =>
      readCache(page).then(
        (cache) =>
          cache?.clientState.queries.some((query) => query.queryKey[0] === 'bank-transactions') ??
          false,
      ),
    )
    .toBe(true);
}

async function expectSignedInAs(home: HomePage, account: {name: string}) {
  await home.openProfile();
  await expect(home.accountName).toHaveText(account.name);
}

test('does not send an unreachable session check to login', async ({page}) => {
  await page.route('**/accounts/me', (route) => route.abort('failed'));
  await page.goto('/transactions');
  await expect(unreachableHeading(page)).toBeVisible();
  await expect(page).toHaveURL(/\/transactions(?:\?|$)/);
  await expect(page.getByRole('button', {name: 'Try again'})).toBeVisible();
});

test.describe('offline shell', () => {
  test.use({storageState: {cookies: [], origins: []}});

  test('takes over a tab whose page arrives while the shell activates', async ({page, context}) => {
    await context.route(`${API_URL}/accounts/me`, (route) =>
      fulfillJson(route, {message: 'Unauthorized'}, 401),
    );
    let releaseInstall!: () => void;
    const installHeld = new Promise<void>((resolve) => (releaseInstall = resolve));
    await context.route('**/index.html', async (route) => {
      await installHeld;
      await route.fallback();
    });
    let releasePage!: () => void;
    const pageHeld = new Promise<void>((resolve) => (releasePage = resolve));
    try {
      await page.goto('/login');
      await expect
        .poll(() =>
          page.evaluate(
            async () => !!(await navigator.serviceWorker.getRegistration())?.installing,
          ),
        )
        .toBe(true);
      const other = await context.newPage();
      let markPageRequested!: () => void;
      const pageRequested = new Promise<void>((resolve) => (markPageRequested = resolve));
      await other.route('**/login', async (route) => {
        markPageRequested();
        await pageHeld;
        await route.fallback();
      });
      const opening = other.goto('/login');
      await pageRequested;
      releaseInstall();
      await waitForOfflineShell(page);
      releasePage();
      await opening;
      await waitForOfflineShell(other);
    } finally {
      releaseInstall();
      releasePage();
    }
  });
});

test.describe('saved app', () => {
  test.use({storageState: VERIFIED_USER_AUTH_FILE});

  test('opens saved transactions on a phone-width offline reload and new tab', async ({
    page,
    context,
  }) => {
    test.setTimeout(25000);
    await page.setViewportSize({width: 393, height: 852});
    await saveTransactions(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText('Coffee shop')).toBeVisible();
    await expect(savedStatus(page)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const reopened = await context.newPage();
    await reopened.goto('/transactions');
    await expect(reopened.getByText('Coffee shop')).toBeVisible();
    await reopened.close();
    await context.setOffline(false);
    await expect(savedStatus(page)).not.toBeVisible({timeout: 15000});
  });

  test('keeps saved data while the server is unreachable despite browser connectivity', async ({
    page,
  }) => {
    test.setTimeout(25000);
    await saveTransactions(page);
    let unavailable = true;
    for (const endpoint of ['accounts/me', 'health']) {
      await page.route(`**/${endpoint}`, (route) =>
        unavailable ? route.abort('failed') : route.continue(),
      );
    }
    await page.reload();
    await expect(savedStatus(page)).toBeVisible();
    await expect(page.getByText('Coffee shop')).toBeVisible();
    await expect(page).toHaveURL(/\/transactions(?:\?|$)/);
    unavailable = false;
    await expect(savedStatus(page)).not.toBeVisible({timeout: 15000});
    await expect(page.getByText('Coffee shop')).toBeVisible();
  });

  test('keeps loaded bank connections visible when a refresh fails', async ({page}) => {
    let requests = 0;
    await routeBankConnectionsApi(page, async (route) => {
      if (requests++ > 0) return route.abort('failed');
      const connections = (await (await route.fetch()).json()) as {syncStatus: string}[];
      await route.fulfill({json: connections.map((c) => ({...c, syncStatus: 'QUEUED'}))});
    });
    await page.goto('/accounts');
    const cards = page.locator('[data-testid^="bank-group-"]');
    await expect(cards.first()).toBeVisible();
    await expect.poll(() => requests, {timeout: 12_000}).toBeGreaterThan(1);
    await expect(savedStatus(page)).toBeVisible();
    await expect(cards.first()).toBeVisible();
    await expect(page.getByText("Couldn't load accounts")).not.toBeVisible();
  });

  test('reports a failed refresh when Wisp answers with an error', async ({page}) => {
    let requests = 0;
    await routeBankConnectionsApi(page, async (route) => {
      if (requests++ > 0) return fulfillJson(route, {message: 'Unavailable'}, 503);
      const connections = (await (await route.fetch()).json()) as {syncStatus: string}[];
      await route.fulfill({json: connections.map((c) => ({...c, syncStatus: 'QUEUED'}))});
    });
    await page.goto('/accounts');
    await expect(page.locator('[data-testid^="bank-group-"]').first()).toBeVisible();
    await expect.poll(() => requests, {timeout: 12_000}).toBeGreaterThan(1);
    await expect(page.getByRole('heading', {name: "Couldn't load accounts"})).toBeVisible();
    await expect(savedStatus(page)).not.toBeVisible();
  });

  test.describe('when Wisp stops answering', () => {
    let failedRequests: string[] = [];
    const apiRequests = `${API_URL}/**`;
    const failRequest = (route: Route) => {
      failedRequests.push(new URL(route.request().url()).pathname);
      return route.abort('failed');
    };
    const loseConnection = async (page: Page) => {
      failedRequests = [];
      await page.route(apiRequests, failRequest);
      await refocus(page);
    };
    const restoreConnection = (page: Page) => page.unroute(apiRequests, failRequest);

    test('keeps the loaded bank account filter usable and refreshes it on reconnect', async ({
      page,
    }) => {
      test.setTimeout(25000);
      let connectionRequests = 0;
      await transformBankConnections(page, (connections) => {
        connectionRequests++;
        return withSecondAccount(connections);
      });
      await page.goto('/transactions');
      const filters = await openTransactionFilter(page, 'Bank accounts');
      const chip = page.getByRole('button', {name: /^Remove filter: .*Daily spending/});
      await filters.getByRole('option', {name: /Daily spending/}).click();
      await expect(page).toHaveURL(/bankAccountIds/);
      await expect(chip).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(filters).toBeHidden();
      const loadedRequests = connectionRequests;

      await loseConnection(page);
      await expect.poll(() => failedRequests).toContain('/bank-connections');
      await expect(savedStatus(page)).toBeVisible();
      await openTransactionFilter(page, 'Bank accounts');
      await expect(chip).toBeVisible();
      await expect(filters.getByRole('option', {name: /Secondary spending/})).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(filters).toBeHidden();

      await restoreConnection(page);
      await expect(savedStatus(page)).not.toBeVisible({timeout: 15000});
      await expect.poll(() => connectionRequests).toBeGreaterThan(loadedRequests);
      await openTransactionFilter(page, 'Bank accounts');
      await expect(chip).toBeVisible();
      await expect(filters.getByRole('option', {name: /Secondary spending/})).toBeVisible();
    });

    test('says the bank accounts could not load, with no options, when they never loaded', async ({
      page,
    }) => {
      await routeBankConnectionsApi(page, (route) => route.abort('failed'));
      await page.route('**/health', (route) => route.abort('failed'));
      await page.goto('/transactions');
      await expect(page.getByText('Coffee shop')).toBeVisible();
      await expect(savedStatus(page)).toBeVisible();
      const filters = await openTransactionFilter(page, 'Bank accounts');
      const pane = filters.getByTestId('filter-pane-scroll-area');
      await expect(pane.getByRole('alert').getByRole('heading')).toHaveText(
        "Couldn't load bank accounts",
      );
      await expect(pane.getByRole('option')).toHaveCount(0);
      expect(await countAfterToasts(page, page.getByText("Couldn't load bank accounts"))).toBe(1);
    });

    test('says the bank accounts could not load when Wisp answers with an error', async ({
      page,
    }) => {
      let failing = false;
      await routeBankConnectionsApi(page, async (route) => {
        if (failing) return fulfillJson(route, {message: 'Unavailable'}, 503);
        const response = await route.fetch();
        await route.fulfill({
          response,
          json: withSecondAccount((await response.json()) as BankConnection[]),
        });
      });
      await page.goto('/transactions');
      const filters = await openTransactionFilter(page, 'Bank accounts');
      const pane = filters.getByTestId('filter-pane-scroll-area');
      await expect(pane.getByRole('option', {name: /Secondary spending/})).toBeVisible();

      failing = true;
      await refocus(page);
      await expect(pane.getByRole('alert').getByRole('heading')).toHaveText(
        "Couldn't load bank accounts",
      );
      await expect(pane.getByRole('alert')).toContainText(/503 · \d{2}:\d{2}/);
      await expect(savedStatus(page)).not.toBeVisible();
      expect(await countAfterToasts(page, page.getByText('The server had an error.'))).toBe(1);
    });
  });

  test('removes saved data from a tab left offline past the saved-data limit, and an online tab stays signed in', async ({
    page,
    context,
  }) => {
    test.setTimeout(25000);
    await context.clock.install();
    await saveTransactions(page);
    const online = await context.newPage();
    const onlineHome = new HomePage(online);
    await online.goto('/');
    await expect(onlineHome.sidebar).toBeVisible();
    await page.route(`${API_URL}/**`, (route) => route.abort('internetdisconnected'));
    await refocus(page);
    await expect(savedStatus(page)).toBeVisible();
    const savedAt = Date.now();

    await context.clock.fastForward('25:00:00');
    await expect(unreachableHeading(page)).toBeVisible();
    await expect(page.getByText('Coffee shop')).not.toBeVisible();
    await flushPersistence(online);
    const cache = await readCache(page);
    expect(
      cache?.clientState.queries.filter((query) => query.state.dataUpdatedAt <= savedAt) ?? [],
    ).toEqual([]);
    await expect(online).not.toHaveURL(/\/login$/);
    await expect(onlineHome.sidebar).toBeVisible();
    await expect(savedStatus(online)).not.toBeVisible();
  });

  test('rejects expired account data even if the cache was saved recently', async ({
    page,
    context,
  }) => {
    await saveTransactions(page);
    await page.evaluate((key) => {
      const cache = JSON.parse(localStorage.getItem(key)!) as SavedCache;
      for (const query of cache.clientState.queries)
        query.state.dataUpdatedAt = Date.now() - 25 * 60 * 60 * 1000;
      localStorage.setItem(key, JSON.stringify(cache));
    }, CACHE_KEY);
    await context.setOffline(true);
    await page.reload();
    await expect(unreachableHeading(page)).toBeVisible();
    await expect(page.getByText('Coffee shop')).not.toBeVisible();
  });

  test('does not cache API responses, session identifiers or arbitrary resources in the shell', async ({
    page,
    context,
  }) => {
    await saveTransactions(page);
    let sessionsLoadedAt = Infinity;
    await page.route('**/auth/sessions', async (route) => {
      const response = await route.fetch();
      sessionsLoadedAt = Date.now();
      await route.fulfill({response});
    });
    await page.goto('/settings/security');
    await expect(new SecuritySettingsPage(page).currentSessionCard).toBeVisible();
    await expect
      .poll(async () => ((await readCache(page))?.timestamp ?? 0) > sessionsLoadedAt)
      .toBe(true);
    const cachedPaths = await page.evaluate(async () => {
      const paths: string[] = [];
      for (const name of await caches.keys()) {
        if (!name.startsWith('wisp-shell-')) continue;
        const cache = await caches.open(name);
        for (const request of await cache.keys()) paths.push(new URL(request.url).pathname);
      }
      return paths;
    });
    expect(cachedPaths).toContain('/index.html');
    expect(
      cachedPaths.every(
        (path) =>
          path === '/index.html' ||
          path === '/manifest.webmanifest' ||
          path === '/browser-check.js' ||
          path.startsWith('/assets/') ||
          /\.(png|svg|ico)$/.test(path),
      ),
    ).toBe(true);
    const savedRoots = (await readCache(page))!.clientState.queries.map(
      (query) => query.queryKey[0],
    );
    expect(savedRoots).not.toContain('sessions');
    await context.setOffline(true);
    expect(
      await page.evaluate(async () => {
        try {
          await fetch('/private-export.json');
          return true;
        } catch {
          return false;
        }
      }),
    ).toBe(false);
  });
});

test('logging out while Wisp is unreachable clears saved data', async ({
  page,
  context,
  freshAccount: _account,
  homePage,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(homePage.sidebar).toBeVisible();
  await expect.poll(() => readCache(page)).not.toBe(null);
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await expect(savedStatus(page)).toBeVisible();
  await homePage.logOut();
  await expect.poll(() => readCache(page)).toBe(null);
  await expect(homePage.sidebar).toBeHidden();
  await expect(page.getByText("Couldn't confirm the logout")).toBeVisible();
  await expect(page).toHaveURL(/\/login$/);
  expect(errors).toEqual([]);
  await page.reload();
  await expect(unreachableHeading(page)).toBeVisible();
});

test('asks for a secure connection where the browser has no Web Locks', async ({
  page,
  freshAccount,
  homePage,
}) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await page.goto('/');
  await expect(homePage.sidebar).toBeVisible();
  await expect.poll(() => readCache(page)).not.toBe(null);
  // Browsers: withhold Web Locks on plain HTTP origins other than localhost.
  await page.addInitScript(() => {
    delete (Navigator.prototype as {locks?: unknown}).locks;
  });
  const apiRequests: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith(API_URL)) apiRequests.push(request.url());
  });
  await page.reload();
  await expect(page.getByRole('heading', {name: 'Wisp needs a secure connection'})).toBeVisible();
  await expect(homePage.sidebar).toBeHidden();
  await expect(page.getByText(freshAccount.name)).not.toBeVisible();
  expect(apiRequests).toEqual([]);
  expect(errors).toEqual([]);
});

test('a failed login in another tab leaves a signed-in tab as it is, and another person logging in there signs it out', async ({
  page,
  context,
  request,
  freshAccount,
  homePage,
}) => {
  const next = await createVerifiedAccount(request);
  await context.clock.install();
  await context.clearCookies();
  const other = await context.newPage();
  const otherLogin = new LoginPage(other);
  await otherLogin.navigate();
  await expect(otherLogin.submitButton).toBeVisible();
  await new LoginPage(page).login(freshAccount.email, freshAccount.password);
  await expectSignedInAs(homePage, freshAccount);
  await expect.poll(() => readCache(page)).not.toBe(null);

  await otherLogin.emailInput.fill('nobody@example.com');
  await otherLogin.passwordInput.fill('not-the-password');
  await otherLogin.submitButton.click();
  await expect(otherLogin.invalidCredentialsError).toBeVisible();
  await flushPersistence(other);
  expect(await readCache(page)).not.toBe(null);
  await expect(homePage.accountName).toHaveText(freshAccount.name);

  await otherLogin.emailInput.fill(next.email);
  await otherLogin.passwordInput.fill(next.password);
  await otherLogin.submitButton.click();
  const otherHome = new HomePage(other);
  await otherHome.openProfile();
  await expect(otherHome.accountEmail).toHaveText(next.email);
  await expect(page).toHaveURL(/\/login$/);
  await expect(homePage.sidebar).toBeHidden();
  await expect(page.getByText(freshAccount.name)).not.toBeVisible();
});

test('a logout that could not reach Wisp is completed once it is reachable again', async ({
  page,
  context,
  freshAccount: _account,
  homePage,
}) => {
  test.setTimeout(30000);
  await page.goto('/transactions');
  await expect(homePage.sidebar).toBeVisible();
  await expect.poll(() => readCache(page)).not.toBe(null);
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await expect(savedStatus(page)).toBeVisible();
  await homePage.logOut();
  await expect.poll(() => readCache(page)).toBe(null);

  await context.setOffline(false);
  await expect
    .poll(() => serverSessionStatus(page), {
      timeout: 20_000,
    })
    .toBe(401);
  await expect(homePage.sidebar).toBeHidden();
  expect(await readCache(page)).toBe(null);
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
  await expect(homePage.sidebar).toBeHidden();
});

test('logout clears private data even when its pending marker cannot be stored', async ({
  page,
  context,
  freshAccount: _account,
  homePage,
}) => {
  await page.goto('/');
  await expect(homePage.sidebar).toBeVisible();
  await expect.poll(() => readCache(page)).not.toBe(null);
  await page.evaluate(() => {
    const original = Object.getOwnPropertyDescriptor(Storage.prototype, 'setItem')!.value as (
      this: Storage,
      key: string,
      value: string,
    ) => void;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key === 'wisp-pending-logout') throw new DOMException('Full', 'QuotaExceededError');
      original.call(this, key, value);
    };
  });
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await expect(savedStatus(page)).toBeVisible();
  await homePage.logOut();
  await expect.poll(() => readCache(page)).toBe(null);
  await expect(homePage.sidebar).toBeHidden();
  await context.setOffline(false);
  await expect
    .poll(() => serverSessionStatus(page), {
      timeout: 20_000,
    })
    .toBe(401);
});

test('two reconnecting tabs finish a pending logout only once', async ({
  page,
  context,
  freshAccount,
  homePage,
}) => {
  test.setTimeout(30000);
  await page.goto('/');
  await expectSignedInAs(homePage, freshAccount);
  const other = await context.newPage();
  const otherHome = new HomePage(other);
  await other.goto('/');
  await expectSignedInAs(otherHome, freshAccount);
  await waitForOfflineShell(page);
  await waitForOfflineShell(other);
  await context.setOffline(true);
  await expect(savedStatus(page)).toBeVisible();
  await homePage.logOut();
  await expect.poll(() => readCache(page)).toBe(null);
  let requests = 0;
  let release!: () => void;
  const held = new Promise<void>((resolve) => (release = resolve));
  await context.route('**/auth/logout', async (route) => {
    requests++;
    const response = await route.fetch();
    await held;
    await route.fulfill({response});
  });
  try {
    await context.setOffline(false);
    await expect.poll(() => logoutLocks(page)).toEqual({held: 1, pending: 1});
    await expect.poll(() => requests).toBe(1);
  } finally {
    release();
  }
  await expect.poll(() => logoutLocks(page)).toEqual({held: 0, pending: 0});
  expect(requests).toBe(1);
  for (const tab of [page, other])
    expect(await tab.evaluate(() => localStorage.getItem('wisp-pending-logout'))).toBe(null);
  expect(await serverSessionStatus(page)).toBe(401);
  await expect(homePage.sidebar).toBeHidden();
  await expect(otherHome.sidebar).toBeHidden();
});

test('an account save finishing after logout in another tab does not restore saved data', async ({
  page,
  context,
  freshAccount,
  homePage,
}) => {
  await context.clock.install();
  await page.goto('/settings/profile');
  await page.getByTestId('edit-name-button').click();
  const name = page.getByTestId('name-input');
  await expect(name).toHaveValue(freshAccount.name);
  await expect.poll(() => readCache(page)).not.toBe(null);
  let releaseSave!: () => void;
  const saveReleased = new Promise<void>((resolve) => (releaseSave = resolve));
  let saveHeld = false;
  await page.route('**/accounts/me', async (route) => {
    if (route.request().method() !== 'PATCH') return route.continue();
    const current = (await (await route.fetch({method: 'GET'})).json()) as object;
    saveHeld = true;
    await saveReleased;
    await route.fulfill({json: {...current, name: 'Late example'}});
  });
  try {
    await name.fill('Late example');
    await page.getByTestId('save-name-button').click();
    await expect.poll(() => saveHeld).toBe(true);

    const other = await context.newPage();
    await other.goto('/');
    await new HomePage(other).logOut();
    await expect(other).toHaveURL(/\/login$/);
    await expect.poll(() => readCache(page)).toBe(null);
    await expect(homePage.accountName).not.toBeVisible();
  } finally {
    releaseSave();
  }
  await expect(nameSaveOutcome(page)).toBeVisible();
  await flushPersistence(page);
  expect(await readCache(page)).toBe(null);
  await expect(homePage.accountName).not.toBeVisible();
});

test('a save finishing after logout and a new login does not sign out the new account', async ({
  page,
  request,
  freshAccount,
  homePage,
  loginPage,
}) => {
  const next = await createVerifiedAccount(request);
  await page.goto('/settings/profile');
  await page.getByTestId('edit-name-button').click();
  const name = page.getByTestId('name-input');
  await expect(name).toHaveValue(freshAccount.name);
  let releaseSave!: () => void;
  const saveReleased = new Promise<void>((resolve) => (releaseSave = resolve));
  let saveHeld = false;
  await page.route('**/accounts/me', async (route) => {
    if (route.request().method() !== 'PATCH') return route.fallback();
    saveHeld = true;
    await saveReleased;
    await fulfillJson(route, {message: 'Unauthorized'}, 401);
  });
  try {
    await name.fill('Late example');
    await page.getByTestId('save-name-button').click();
    await expect.poll(() => saveHeld).toBe(true);
    await page.keyboard.press('Escape');
    await expect(overSettings(page)).toBeHidden();
    await homePage.logOut();
    await loginPage.emailInput.fill(next.email);
    await loginPage.passwordInput.fill(next.password);
    await loginPage.submitButton.click();
    await homePage.openProfile();
    await expect(homePage.accountEmail).toHaveText(next.email);
    await expect.poll(() => readCache(page)).not.toBe(null);
  } finally {
    releaseSave();
  }
  await expect(nameSaveOutcome(page)).toHaveText(/Couldn't save your name/);
  expect(await readCache(page)).not.toBe(null);
  await expect(page).not.toHaveURL(/\/login$/);
  await expect(homePage.accountEmail).toHaveText(next.email);
  expect(await serverSessionStatus(page)).toBe(200);
});

test('logout clears saved data in other open tabs too', async ({
  page,
  context,
  freshAccount,
  homePage,
}) => {
  await page.goto('/');
  await expectSignedInAs(homePage, freshAccount);
  await expect.poll(() => readCache(page)).not.toBe(null);
  const other = await context.newPage();
  const otherHome = new HomePage(other);
  await other.goto('/');
  await expectSignedInAs(otherHome, freshAccount);
  await homePage.logOut();
  await expect(page).toHaveURL(/\/login$/);
  await expect(otherHome.sidebar).toBeHidden();
  await expect.poll(() => readCache(other)).toBe(null);
  await expect(other).toHaveURL(/\/login$/);
});

test('a signed-out tab that finds a new session signs out again when that session ends', async ({
  page,
  context,
  freshAccount,
  homePage,
}) => {
  await context.clearCookies();
  await new LoginPage(page).login(freshAccount.email, freshAccount.password);
  await expectSignedInAs(homePage, freshAccount);
  await homePage.logOut();
  await expect(page).toHaveURL(/\/login$/);

  const other = await context.newPage();
  await new LoginPage(other).login(freshAccount.email, freshAccount.password);
  await expectSignedInAs(new HomePage(other), freshAccount);
  const sessionFound = page.waitForResponse(
    (response) => new URL(response.url()).pathname.endsWith('/accounts/me') && response.ok(),
  );
  await context.setOffline(true);
  await context.setOffline(false);
  await sessionFound;
  await page.getByRole('link', {name: 'Wisp home'}).click();
  await expectSignedInAs(homePage, freshAccount);

  await logOutOnServer(page);
  await refocus(page);
  await expect(page).toHaveURL(/\/login$/);
});

test('a logout in another tab leaves a signed-out tab where it is', async ({
  page,
  context,
  freshAccount,
  homePage,
}) => {
  await context.clearCookies();
  const other = new SignupPage(await context.newPage());
  await other.navigate();
  await other.emailInput.fill('person@example.com');
  await new LoginPage(page).login(freshAccount.email, freshAccount.password);
  await expectSignedInAs(homePage, freshAccount);
  await expect.poll(() => readCache(page)).not.toBe(null);
  await other.page.evaluate((key) => {
    window.addEventListener('storage', (event) => {
      if (event.key === key && event.newValue === null) document.body.dataset.cacheRemoved = '';
    });
  }, CACHE_KEY);
  await homePage.logOut();
  await expect(page).toHaveURL(/\/login$/);
  await expect(other.page.locator('body[data-cache-removed]')).toBeAttached();
  await expect(other.page).toHaveURL(/\/signup$/);
  await expect(other.emailInput).toHaveValue('person@example.com');
});

test('a session check answered after a logout in another tab does not sign that tab in', async ({
  page,
  context,
  freshAccount: _account,
  homePage,
}) => {
  await context.clock.install();
  const other = await context.newPage();
  const otherHome = new HomePage(other);
  let releaseCheck!: () => void;
  const checkReleased = new Promise<void>((resolve) => (releaseCheck = resolve));
  let heldCheck: Request | undefined;
  let checks = 0;
  await other.route('**/accounts/me', async (route) => {
    if (route.request().method() !== 'GET' || checks++ > 0) return route.fallback();
    const response = await route.fetch();
    heldCheck = route.request();
    await checkReleased;
    await route.fulfill({response});
  });
  try {
    void other.goto('/');
    await expect.poll(() => !!heldCheck).toBe(true);

    await page.goto('/');
    await expect(homePage.sidebar).toBeVisible();
    await expect.poll(() => readCache(page)).not.toBe(null);
    await homePage.logOut();
    await expect(page).toHaveURL(/\/login$/);
    await expect.poll(() => checks).toBe(2);
    await expect(other).toHaveURL(/\/login$/);

    const checkFinished = other.waitForEvent('requestfinished', (r) => r === heldCheck);
    releaseCheck();
    await checkFinished;
  } finally {
    releaseCheck();
  }
  await flushPersistence(other);
  await expect(other).toHaveURL(/\/login$/);
  await expect(otherHome.sidebar).toBeHidden();
  expect(await readCache(other)).toBe(null);
});

test('does not queue an offline account change for replay after reconnect', async ({
  page,
  context,
  freshAccount,
}) => {
  test.setTimeout(20000);
  await page.goto('/settings/profile');
  await expect(page.getByTestId('edit-name-button')).toBeVisible();
  let writes = 0;
  page.on('request', (request) => {
    if (request.method() === 'PATCH' && request.url().endsWith('/accounts/me')) writes++;
  });
  await context.setOffline(true);
  // Radix: a modal hides the rest of the page from assistive tech.
  await expect(savedStatus(page)).toBeVisible();
  await page.getByTestId('edit-name-button').click();
  const name = page.getByTestId('name-input');
  await expect(name).toHaveValue(freshAccount.name);
  await name.fill('Offline example');
  await page.getByTestId('save-name-button').click();
  await expect(
    page.getByText("Wisp can't save changes while it's unreachable.", {exact: true}),
  ).toBeVisible();
  expect(writes).toBe(0);
  await page.keyboard.press('Escape');
  await expect(overSettings(page)).toBeHidden();
  await context.setOffline(false);
  await expect(savedStatus(page)).not.toBeVisible({timeout: 15000});
  const account = await page.request.get(`${API_URL}/accounts/me`);
  expect(((await account.json()) as {name: string}).name).toBe(freshAccount.name);
  expect(writes).toBe(0);
});

test('a session check started before a real 401 cannot restore saved data', async ({
  page,
  context,
  freshAccount: _account,
  homePage,
}) => {
  await context.clock.install();
  await page.goto('/transactions');
  await expect(homePage.sidebar).toBeVisible();
  await expect.poll(() => readCache(page)).not.toBe(null);
  await context.setOffline(true);
  await expect(savedStatus(page)).toBeVisible();
  let releaseAccount!: () => void;
  const accountReleased = new Promise<void>((resolve) => (releaseAccount = resolve));
  let markAccountHeld!: (request: Request) => void;
  const accountHeld = new Promise<Request>((resolve) => (markAccountHeld = resolve));
  await page.route('**/accounts/me', async (route) => {
    const response = await route.fetch();
    markAccountHeld(route.request());
    await accountReleased;
    await route.fulfill({response});
  });
  try {
    await page.route(`${API_URL}/bank-transactions?**`, async (route) => {
      await accountHeld;
      await fulfillJson(route, {message: 'Unauthorized'}, 401);
    });
    await context.setOffline(false);
    await expect(page).toHaveURL(/\/login$/);
    await expect.poll(() => readCache(page)).toBe(null);
    const heldCheck = await accountHeld;
    const checkFinished = page.waitForEvent('requestfinished', (r) => r === heldCheck);
    releaseAccount();
    await checkFinished;
  } finally {
    releaseAccount();
  }
  await flushPersistence(page);
  expect(await readCache(page)).toBe(null);
  await expect(page).toHaveURL(/\/login$/);
  await expect(new LoginPage(page).submitButton).toBeVisible();
});

test('confirms a saved session before routing on an online reload', async ({
  page,
  freshAccount: _account,
  homePage,
}) => {
  await page.clock.install({time: HOME_NOW});
  await page.route(`${API_URL}/bank-connections/*/refresh`, (route) =>
    route.fulfill({status: 204}),
  );
  await mockBankConnections(page, [HOME_CONNECTION]);
  await mockHomeHistory(page);
  await mockJson(page, '**/reporting-currency', SETTLED_REPORTING_CURRENCY);
  await page.goto('/');
  await expect(homePage.paceFigure).toHaveText('€1,200');
  await expect
    .poll(async () =>
      (await readCache(page))?.clientState.queries.some(
        (query) => query.queryKey[1] === 'spending-pace',
      ),
    )
    .toBe(true);
  const raised = homeHistory({
    spending: () => ({...USUAL_SPENDING, HOUSING_AND_UTILITIES: 1300}),
  });
  let releasePace!: () => void;
  const paceReleased = new Promise<void>((resolve) => (releasePace = resolve));
  let paceHeld = false;
  await page.route('**/bank-transactions/spending-pace?**', async (route) => {
    paceHeld = true;
    await paceReleased;
    await fulfillJson(
      route,
      raised.paceOf(new URL(route.request().url()).searchParams.get('asOf')!),
    );
  });
  try {
    await page.reload();
    await expect(homePage.paceFigure).toHaveText('€1,200');
    await expect.poll(() => paceHeld).toBe(true);
  } finally {
    releasePace();
  }
  await expect(homePage.paceFigure).toHaveText('€1,300');

  await page.goto('/settings/appearance');
  await expect(homePage.sidebar).toBeVisible();
  await expect.poll(() => readCache(page)).not.toBe(null);
  expect((await logOutOnServer(page)).status()).toBe(200);

  let releaseCheck!: () => void;
  const checkReleased = new Promise<void>((resolve) => (releaseCheck = resolve));
  let checkHeld = false;
  await page.route(`${API_URL}/accounts/me`, async (route) => {
    const response = await route.fetch();
    checkHeld = true;
    await checkReleased;
    await route.fulfill({response});
  });
  try {
    await page.reload();
    await expect.poll(() => checkHeld).toBe(true);
    await expect(
      settingsDialog(page).getByRole('radiogroup', {name: 'Theme', exact: true}),
    ).toHaveCount(0);
    await expect(homePage.sidebar).toBeHidden();
  } finally {
    releaseCheck();
  }
  await expect(page).toHaveURL(/\/login$/);
  await expect(new LoginPage(page).submitButton).toBeVisible();
  await expect.poll(() => readCache(page)).toBe(null);
});

for (const outage of ['browser offline', 'Wisp unreachable'] as const) {
  test(`a saved session revoked while ${outage} redirects to login on reconnect`, async ({
    page,
    context,
    freshAccount: _account,
    homePage,
  }) => {
    test.setTimeout(30000);
    await page.goto('/help');
    await expect(homePage.sidebar).toBeVisible();
    await waitForOfflineShell(page);
    await expect.poll(() => readCache(page)).not.toBe(null);

    let unavailable = true;
    if (outage === 'browser offline') await context.setOffline(true);
    else
      await page.route(`${API_URL}/**`, (route) =>
        unavailable ? route.abort('failed') : route.fallback(),
      );
    await page.reload();
    await expect(savedStatus(page)).toBeVisible();
    await expect(page.getByRole('heading', {level: 1, name: 'Help'})).toBeVisible();
    expect(await page.evaluate(() => navigator.onLine)).toBe(outage !== 'browser offline');
    expect((await logOutOnServer(page)).status()).toBe(200);

    const rejectedCheck = page.waitForResponse(
      (response) => response.url() === `${API_URL}/accounts/me` && response.status() === 401,
    );
    unavailable = false;
    if (outage === 'browser offline') await context.setOffline(false);
    else await page.evaluate(() => window.dispatchEvent(new Event('focus')));
    await rejectedCheck;
    await expect(page).toHaveURL(/\/login$/);
    await expect(new LoginPage(page).submitButton).toBeVisible();
    await expect(homePage.sidebar).toBeHidden();
    await expect.poll(() => readCache(page)).toBe(null);
  });
}

test('a session revoked on the server clears saved data, signs out other tabs and is not reopened offline', async ({
  page,
  context,
  freshAccount: _account,
  homePage,
}) => {
  await page.goto('/');
  await expect(homePage.sidebar).toBeVisible();
  await expect.poll(() => readCache(page)).not.toBe(null);
  const other = await context.newPage();
  await mockBankConnections(other, [HOME_CONNECTION]);
  await other.goto('/accounts');
  const otherTotal = other.getByTestId('accounts-total');
  await expect(otherTotal).toContainText('24,300.00');
  const revoked = await logOutOnServer(page);
  expect(revoked.status()).toBe(200);
  await page.reload();
  await expect(page).toHaveURL(/\/login$/);
  await expect.poll(() => readCache(page)).toBe(null);
  await expect(other).toHaveURL(/\/login$/);
  await expect(otherTotal).toBeHidden();
  await expect(new HomePage(other).sidebar).toBeHidden();
  await other.close();
  await waitForOfflineShell(page);
  await context.setOffline(true);
  await page.reload();
  await expect(unreachableHeading(page)).toBeVisible();
  await expect(homePage.sidebar).toBeHidden();
});
