import type {Page, Route} from '@playwright/test';
import type {BankConnection, TestBankDataRequest} from '@wisp/contracts';

import {API_URL, expect, filterPanel, securitySettings, sidebar, test} from '../../fixtures';
import {fulfillJson, routeBankConnectionsApi} from '../../utils/api-mocks';
import {expectNoHorizontalOverflow} from '../../utils/layout';
import {
  SAVED_DATA_KEY,
  type SavedData,
  flushPersistence,
  offlineStatus,
  readSavedData,
  refocus,
  unreachableHeading,
  waitForOfflineShell,
} from '../../utils/saved-data';
import {countAfterToasts, toasts} from '../../utils/toasts';

const COFFEE: TestBankDataRequest = {
  accounts: [
    {
      name: 'Daily spending',
      transactions: [{amount: '-3.40', bookingDate: '2026-08-24', description: 'Coffee shop'}],
    },
  ],
};
const TWO_ACCOUNTS: TestBankDataRequest = {
  accounts: [...COFFEE.accounts, {name: 'Secondary spending'}],
};

async function saveTransactions(page: Page) {
  await page.goto('/transactions');
  await expect(page.getByText('Coffee shop')).toBeVisible();
  await waitForOfflineShell(page);
  await expect
    .poll(async () =>
      ((await readSavedData(page))?.clientState.queries ?? []).some(
        (query) => query.queryKey[0] === 'bank-transactions',
      ),
    )
    .toBe(true);
}

// Enable Banking: only the provider can put a sync in progress, so the first reply marks the connections syncing.
async function syncingThenFailing(page: Page, fail: (route: Route) => Promise<void>) {
  let requests = 0;
  await routeBankConnectionsApi(page, async (route) => {
    requests++;
    if (requests > 1) return fail(route);
    const connections = (await (await route.fetch()).json()) as BankConnection[];
    await route.fulfill({json: connections.map((c) => ({...c, syncStatus: 'QUEUED'}))});
  });
  return () => requests;
}

async function bankConnectionsFailWhen(page: Page, failing: () => boolean) {
  await routeBankConnectionsApi(page, (route) =>
    failing() ? fulfillJson(route, {message: 'Unavailable'}, 503) : route.fallback(),
  );
}

test('does not send an unreachable session check to login', async ({page}) => {
  await page.route('**/accounts/me', (route) => route.abort('failed'));
  await page.goto('/transactions');
  await expect(unreachableHeading(page)).toBeVisible();
  await expect(page).toHaveURL(/\/transactions(?:\?|$)/);
  await expect(page.getByRole('button', {name: 'Try again'})).toBeVisible();
});

test('the offline shell takes over a tab whose page arrives while the shell activates', async ({
  page,
  context,
}) => {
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
        page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.installing),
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

test.describe('saved app', () => {
  test('opens saved transactions on a phone-width offline reload and new tab', async ({
    page,
    context,
    bankData,
  }) => {
    test.setTimeout(25000);
    await bankData(COFFEE);
    await page.setViewportSize({width: 393, height: 852});
    await saveTransactions(page);
    await context.setOffline(true);
    await page.reload();
    await expect(page.getByText('Coffee shop')).toBeVisible();
    await expect(offlineStatus(page)).toBeVisible();
    await expectNoHorizontalOverflow(page);
    const reopened = await context.newPage();
    await reopened.goto('/transactions');
    await expect(reopened.getByText('Coffee shop')).toBeVisible();
    await reopened.close();
    await context.setOffline(false);
    await expect(offlineStatus(page)).toBeHidden({timeout: 15000});
  });

  test('keeps saved data while the server is unreachable despite browser connectivity', async ({
    page,
    bankData,
  }) => {
    test.setTimeout(25000);
    await bankData(COFFEE);
    await saveTransactions(page);
    let unavailable = true;
    for (const endpoint of ['accounts/me', 'health']) {
      await page.route(`**/${endpoint}`, (route) =>
        unavailable ? route.abort('failed') : route.continue(),
      );
    }
    await page.reload();
    await expect(offlineStatus(page)).toBeVisible();
    await expect(page.getByText('Coffee shop')).toBeVisible();
    await expect(page).toHaveURL(/\/transactions(?:\?|$)/);
    unavailable = false;
    await expect(offlineStatus(page)).toBeHidden({timeout: 15000});
    await expect(page.getByText('Coffee shop')).toBeVisible();
  });

  test('keeps loaded bank connections visible when a refresh fails', async ({page, bankData}) => {
    await bankData(COFFEE);
    const requests = await syncingThenFailing(page, (route) => route.abort('failed'));
    await page.goto('/accounts');
    const bank = page.getByRole('region', {name: 'ABN AMRO'});
    await expect(bank).toBeVisible();
    await expect.poll(requests, {timeout: 12_000}).toBeGreaterThan(1);
    await expect(offlineStatus(page)).toBeVisible();
    await expect(bank).toBeVisible();
    await expect(page.getByText("Couldn't load accounts")).toBeHidden();
  });

  test('reports a failed refresh when Wisp answers with an error', async ({page, bankData}) => {
    await bankData(COFFEE);
    const requests = await syncingThenFailing(page, (route) =>
      fulfillJson(route, {message: 'Unavailable'}, 503),
    );
    await page.goto('/accounts');
    await expect(page.getByRole('region', {name: 'ABN AMRO'})).toBeVisible();
    await expect.poll(requests, {timeout: 12_000}).toBeGreaterThan(1);
    await expect(page.getByRole('heading', {name: "Couldn't load accounts"})).toBeVisible();
    await expect(offlineStatus(page)).toBeHidden();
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
      bankData,
    }) => {
      test.setTimeout(25000);
      await bankData(TWO_ACCOUNTS);
      let connectionRequests = 0;
      page.on('request', (request) => {
        if (request.url() === `${API_URL}/bank-connections`) connectionRequests++;
      });
      await page.goto('/transactions');
      const filters = await filterPanel(page).open('Bank accounts');
      const chip = page.getByRole('button', {name: /^Remove filter: .*Daily spending/});
      await filters.getByRole('option', {name: /Daily spending/}).click();
      await expect(page).toHaveURL(/bankAccountIds/);
      await expect(chip).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(filters).toBeHidden();
      const loadedRequests = connectionRequests;

      await loseConnection(page);
      await expect.poll(() => failedRequests).toContain('/bank-connections');
      await expect(offlineStatus(page)).toBeVisible();
      await filterPanel(page).open('Bank accounts');
      await expect(chip).toBeVisible();
      await expect(filters.getByRole('option', {name: /Secondary spending/})).toBeVisible();
      await page.keyboard.press('Escape');
      await expect(filters).toBeHidden();

      await restoreConnection(page);
      await expect(offlineStatus(page)).toBeHidden({timeout: 15000});
      await expect.poll(() => connectionRequests).toBeGreaterThan(loadedRequests);
      await filterPanel(page).open('Bank accounts');
      await expect(chip).toBeVisible();
      await expect(filters.getByRole('option', {name: /Secondary spending/})).toBeVisible();
    });

    test('says the bank accounts could not load, with no options, when they never loaded', async ({
      page,
      bankData,
    }) => {
      await bankData(COFFEE);
      await routeBankConnectionsApi(page, (route) => route.abort('failed'));
      await page.goto('/transactions');
      await expect(page.getByText('Coffee shop')).toBeVisible();
      await loseConnection(page);
      await expect(offlineStatus(page)).toBeVisible();
      const filters = await filterPanel(page).open('Bank accounts');
      await expect(filters.getByRole('alert').getByRole('heading')).toHaveText(
        "Couldn't load bank accounts",
      );
      await expect(filters.getByRole('option')).toHaveCount(0);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
    });

    test('says the bank accounts could not load when Wisp answers with an error', async ({
      page,
      bankData,
    }) => {
      await bankData(TWO_ACCOUNTS);
      let failing = false;
      await bankConnectionsFailWhen(page, () => failing);
      await page.goto('/transactions');
      const filters = await filterPanel(page).open('Bank accounts');
      await expect(filters.getByRole('option', {name: /Secondary spending/})).toBeVisible();

      failing = true;
      await refocus(page);
      await expect(filters.getByRole('alert').getByRole('heading')).toHaveText(
        "Couldn't load bank accounts",
      );
      await expect(filters.getByRole('alert')).toContainText(/503 · \d{2}:\d{2}/);
      await expect(offlineStatus(page)).toBeHidden();
      expect(await countAfterToasts(page, page.getByText('The server had an error.'))).toBe(1);
    });
  });

  test('removes saved data from a tab left offline past the saved-data limit, and an online tab stays signed in', async ({
    page,
    context,
    bankData,
  }) => {
    test.setTimeout(25000);
    await bankData(COFFEE);
    await context.clock.install();
    await saveTransactions(page);
    const online = await context.newPage();
    await online.goto('/');
    await expect(sidebar(online).navigation).toBeVisible();
    await page.route(`${API_URL}/**`, (route) => route.abort('internetdisconnected'));
    await refocus(page);
    await expect(offlineStatus(page)).toBeVisible();
    const savedAt = Date.now();

    await context.clock.fastForward('25:00:00');
    await expect(unreachableHeading(page)).toBeVisible();
    await expect(page.getByText('Coffee shop')).toBeHidden();
    await flushPersistence(online);
    const saved = await readSavedData(page);
    expect(
      saved?.clientState.queries.filter((query) => query.state.dataUpdatedAt <= savedAt) ?? [],
    ).toEqual([]);
    await expect(online).not.toHaveURL(/\/login$/);
    await expect(sidebar(online).navigation).toBeVisible();
    await expect(offlineStatus(online)).toBeHidden();
  });

  test('rejects expired account data even if the cache was saved recently', async ({
    page,
    context,
    bankData,
  }) => {
    await bankData(COFFEE);
    await saveTransactions(page);
    await page.evaluate((key) => {
      const cache = JSON.parse(localStorage.getItem(key)!) as SavedData;
      for (const query of cache.clientState.queries)
        query.state.dataUpdatedAt = Date.now() - 25 * 60 * 60 * 1000;
      localStorage.setItem(key, JSON.stringify(cache));
    }, SAVED_DATA_KEY);
    await context.setOffline(true);
    await page.reload();
    await expect(unreachableHeading(page)).toBeVisible();
    await expect(page.getByText('Coffee shop')).toBeHidden();
  });

  test('does not cache API responses, session identifiers or arbitrary resources in the shell', async ({
    page,
    context,
    bankData,
  }) => {
    await bankData(COFFEE);
    await saveTransactions(page);
    let sessionsLoadedAt = Infinity;
    await page.route('**/auth/sessions', async (route) => {
      const response = await route.fetch();
      sessionsLoadedAt = Date.now();
      await route.fulfill({response});
    });
    await page.goto('/settings/security');
    await expect(securitySettings(page).thisDevice).toBeVisible();
    await expect
      .poll(async () => ((await readSavedData(page))?.timestamp ?? 0) > sessionsLoadedAt)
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
      cachedPaths.filter(
        (path) =>
          path !== '/index.html' &&
          path !== '/manifest.webmanifest' &&
          path !== '/browser-check.js' &&
          !path.startsWith('/assets/') &&
          !/\.(png|svg|ico)$/.test(path),
      ),
    ).toEqual([]);
    const savedRoots = (await readSavedData(page))!.clientState.queries.map(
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
