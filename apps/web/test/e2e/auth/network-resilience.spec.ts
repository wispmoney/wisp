import type {Page, Request, Route} from '@playwright/test';
import type {BankConnection, TestBankDataRequest} from '@wisp/contracts';

import {
  API_URL,
  expect,
  filterPanel,
  loginSettings,
  sidebar,
  test,
  transactionRow,
} from '../../fixtures';
import {
  fulfillError,
  fulfillJson,
  holdRequests,
  loseConnection,
  routeBankConnectionsApi,
} from '../../utils/api-mocks';
import {runClock, skipClock} from '../../utils/clock';
import {expectNoHorizontalOverflow} from '../../utils/layout';
import {
  SAVED_DATA_KEY,
  type SavedData,
  flushPersistence,
  offlineStatus,
  outdatedStatus,
  readSavedData,
  refocus,
  unreachableHeading,
  waitForOfflineShell,
} from '../../utils/saved-data';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {saveNote} from '../../utils/transaction-details';
import {LOGIN_PAGE} from '../../utils/url';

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

// Enable Banking: only the provider can put a sync in progress.
async function syncingThenFailing(page: Page, fail: (route: Route) => Promise<void>) {
  let requests = 0;
  await routeBankConnectionsApi(page, async (route) => {
    requests++;
    if (requests > 1) return fail(route);
    const response = await route.fetch();
    const connections = (await response.json()) as BankConnection[];
    await fulfillJson<BankConnection[]>(
      route,
      connections.map((c) => ({...c, syncStatus: 'QUEUED'})),
      response,
    );
  });
  return () => requests;
}

async function bankConnectionsFailWhen(page: Page, failing: () => boolean) {
  await routeBankConnectionsApi(page, (route) =>
    failing() ? fulfillError(route, 503, 'Unavailable') : route.fallback(),
  );
}

async function leaveHomeOpen(page: Page, dropped: string[]) {
  const requests: string[] = [];
  page.on('request', (request) => {
    if (request.url().startsWith(`${API_URL}/`)) requests.push(new URL(request.url()).pathname);
  });
  for (const endpoint of dropped) await loseConnection(page, `${API_URL}/${endpoint}`);
  await page.clock.install();
  await page.goto('/');
  await expect(sidebar(page).navigation).toBeVisible();
  for (let second = 0; second < 30; second++) await runClock(page, 1000);
  return (path: string) => requests.filter((asked) => asked === path).length;
}

test('does not send an unreachable session check to login', async ({page}) => {
  await loseConnection(page, '**/accounts/me');
  await page.goto('/transactions');
  await expect(unreachableHeading(page)).toBeVisible();
  await expect(page).toHaveURL(/\/transactions(?:\?|$)/);
  await expect(page.getByRole('button', {name: 'Try again'})).toBeVisible();
});

test('the offline shell takes over a tab whose page arrives while the shell activates', async ({
  page,
  context,
}) => {
  const releaseInstall = await holdRequests(context, '**/index.html');
  let releasePage = () => {};
  try {
    await page.goto('/login');
    await expect
      .poll(() =>
        page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.installing),
      )
      .toBe(true);
    const other = await context.newPage();
    const holdLogin = await holdRequests(other, '**/login');
    releasePage = holdLogin;
    const opening = other.goto('/login');
    await expect.poll(() => holdLogin.held.length).toBeGreaterThan(0);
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
      await loseConnection(page, `**/${endpoint}`, {when: () => unavailable});
    }
    await page.reload();
    await expect(offlineStatus(page)).toBeVisible();
    await expect(page.getByText('Coffee shop')).toBeVisible();
    await expect(page).toHaveURL(/\/transactions(?:\?|$)/);
    unavailable = false;
    await expect(offlineStatus(page)).toBeHidden({timeout: 15000});
    await expect(page.getByText('Coffee shop')).toBeVisible();
  });

  test('opened offline, bank accounts that never loaded show as loading once Wisp answers again', async ({
    page,
    bankData,
  }) => {
    test.setTimeout(25000);
    await bankData(TWO_ACCOUNTS);
    let unavailable = true;
    await routeBankConnectionsApi(page, (route) =>
      unavailable ? route.abort('failed') : route.fallback(),
    );
    await saveTransactions(page);
    for (const endpoint of ['accounts/me', 'health']) {
      await loseConnection(page, `**/${endpoint}`, {when: () => unavailable});
    }
    await page.reload();
    await expect(offlineStatus(page)).toBeVisible();
    const filters = await filterPanel(page).open('Account');
    const failure = filters.getByRole('alert').getByRole('heading');
    await expect(failure).toBeVisible();

    const releaseRead = await holdRequests(page, `${API_URL}/bank-connections`);
    try {
      unavailable = false;
      await expect.poll(() => releaseRead.held.length, {timeout: 15000}).toBeGreaterThan(0);
      await expect(filters.getByText('Loading accounts…')).toBeVisible();
      await expect(filters.getByRole('alert')).toHaveCount(0);
    } finally {
      releaseRead();
    }
    await expect(filters.getByRole('button', {name: /Secondary spending/})).toBeVisible();
  });

  test('transactions opened offline with nothing saved show their loading rows as soon as the device is back online', async ({
    page,
    context,
    bankData,
  }) => {
    test.setTimeout(25000);
    await bankData(COFFEE);
    await page.goto('/');
    await waitForOfflineShell(page);
    await context.setOffline(true);
    await sidebar(page)
      .navigation.getByRole('link', {name: /^Transactions/})
      .click();
    const main = page.getByRole('main');
    await expect(main.getByRole('alert')).toContainText("You're offline");
    const releaseList = await holdRequests(page, `${API_URL}/bank-transactions?**`);
    try {
      await context.setOffline(false);
      await expect.poll(() => releaseList.held.length, {timeout: 15000}).toBeGreaterThan(0);
      await expect(main.getByText('Loading transactions')).toBeAttached();
      await expect(main.getByRole('alert')).toHaveCount(0);
    } finally {
      releaseList();
    }
    await expect(page.getByText('Coffee shop')).toBeVisible();
  });

  test('keeps loaded bank connections visible when a refresh fails and Wisp stops answering', async ({
    page,
    bankData,
  }) => {
    await bankData(COFFEE);
    const requests = await syncingThenFailing(page, (route) => route.abort('failed'));
    await loseConnection(page, `${API_URL}/health`);
    await page.clock.install();
    await page.goto('/accounts');
    const bank = page.getByRole('region', {name: 'ABN AMRO'});
    await expect(bank).toBeVisible();
    await page.clock.runFor(5_000);
    await expect.poll(requests).toBeGreaterThan(1);
    await expect(offlineStatus(page)).toBeVisible();
    await expect(bank).toBeVisible();
    await expect(page.getByText("Couldn't load accounts")).toBeHidden();
  });

  test('stays online when the connection comes back before the check whether Wisp answers has failed', async ({
    page,
    bankData,
  }) => {
    await bankData(COFFEE);
    const requests = await syncingThenFailing(page, (route) => route.abort('failed'));
    const check = await holdRequests(page, `${API_URL}/health`, {
      times: 1,
      then: (route) => route.abort('failed'),
    });
    await page.clock.install();
    await page.goto('/accounts');
    await expect(page.getByRole('region', {name: 'ABN AMRO'})).toBeVisible();
    await page.clock.runFor(5_000);
    await expect.poll(requests).toBeGreaterThan(1);
    await expect.poll(() => check.held.length).toBe(1);
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    const answered = page.waitForResponse(`${API_URL}/health`);
    check();
    await answered;
    await expect(outdatedStatus(page)).toBeVisible();
    await expect(offlineStatus(page)).toBeHidden();
  });

  test('keeps loaded accounts and says they are older when Wisp answers a refresh with an error', async ({
    page,
    bankData,
  }) => {
    await bankData(COFFEE);
    const requests = await syncingThenFailing(page, (route) =>
      fulfillError(route, 503, 'Unavailable'),
    );
    await page.clock.install();
    await page.goto('/accounts');
    const bank = page.getByRole('region', {name: 'ABN AMRO'});
    await expect(bank).toBeVisible();
    await page.clock.runFor(5_000);
    await expect.poll(requests).toBeGreaterThan(1);
    await expect(outdatedStatus(page)).toBeVisible();
    await expect(bank).toBeVisible();
    await expect(offlineStatus(page)).toBeHidden();
  });

  test.describe('when one address keeps failing', () => {
    test.use({serviceWorkers: 'block'});

    test('it shows its own error, and the rest of the app works and saves', async ({
      page,
      bankData,
    }) => {
      test.setTimeout(30_000);
      await bankData(COFFEE);
      const requestsTo = await leaveHomeOpen(page, ['bank-connections']);
      await expect(offlineStatus(page)).toBeHidden();
      expect(requestsTo('/bank-connections')).toBeLessThanOrEqual(8);

      await page.goto('/transactions');
      const filters = await filterPanel(page).open('Account');
      await expect
        .poll(async () => {
          await page.clock.runFor(1000);
          return filters.getByRole('alert').getByRole('heading').allTextContents();
        })
        .toEqual(["Couldn't load bank accounts"]);
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(filters).toBeHidden();
      await transactionRow(page, 'Coffee shop').open.click();
      await saveNote(page, 'With a friend');
      await expect(offlineStatus(page)).toBeHidden();
    });

    test('a refresh of loaded accounts that fails keeps them and says they are older', async ({
      page,
      bankData,
    }) => {
      await bankData(COFFEE);
      const requests = await syncingThenFailing(page, (route) => route.abort('failed'));
      await page.clock.install();
      await page.goto('/accounts');
      const bank = page.getByRole('region', {name: 'ABN AMRO'});
      await expect(bank).toBeVisible();
      await page.clock.runFor(5_000);
      await expect.poll(requests).toBeGreaterThan(1);
      await expect(outdatedStatus(page)).toBeVisible();
      await expect(bank).toBeVisible();
      await expect(offlineStatus(page)).toBeHidden();
    });

    test('the app goes offline without repeating requests when the health check fails too', async ({
      page,
      bankData,
    }) => {
      test.setTimeout(30_000);
      await bankData(COFFEE);
      const requestsTo = await leaveHomeOpen(page, ['bank-connections', 'health']);
      await expect(offlineStatus(page)).toBeVisible();
      expect(requestsTo('/bank-connections')).toBeLessThanOrEqual(3);
      expect(requestsTo('/accounts/me')).toBeLessThanOrEqual(3);
    });
  });

  test.describe('when Wisp stops answering', () => {
    let failedRequests: string[] = [];
    const apiRequests = `${API_URL}/**`;
    const recordFailure = (request: Request) => {
      if (request.url().startsWith(`${API_URL}/`))
        failedRequests.push(new URL(request.url()).pathname);
    };
    const stopAnswering = async (page: Page) => {
      failedRequests = [];
      page.on('requestfailed', recordFailure);
      await loseConnection(page, apiRequests);
      await refocus(page);
    };
    const restoreConnection = async (page: Page) => {
      page.off('requestfailed', recordFailure);
      await page.unroute(apiRequests);
    };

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
      const filters = await filterPanel(page).open('Account');
      const chip = page.getByRole('button', {name: /^Remove account, .*Daily spending/});
      const accountChoice = (name: RegExp, pressed: boolean) =>
        filters.getByRole('button', {name, pressed});
      await accountChoice(/Daily spending/, false).click();
      await filterPanel(page).close();
      await expect(page).toHaveURL(/bankAccountIds/);
      await expect(chip).toBeVisible();
      const loadedRequests = connectionRequests;

      await stopAnswering(page);
      await expect.poll(() => failedRequests).toContain('/bank-connections');
      await expect(offlineStatus(page)).toBeVisible();
      await filterPanel(page).open('Account');
      await expect(accountChoice(/Daily spending/, true)).toBeVisible();
      await expect(accountChoice(/Secondary spending/, false)).toBeVisible();
      await page.keyboard.press('Escape');
      await page.keyboard.press('Escape');
      await expect(filters).toBeHidden();
      await expect(chip).toBeVisible();

      await restoreConnection(page);
      await expect(offlineStatus(page)).toBeHidden({timeout: 15000});
      await expect.poll(() => connectionRequests).toBeGreaterThan(loadedRequests);
      await filterPanel(page).open('Account');
      await expect(accountChoice(/Daily spending/, true)).toBeVisible();
      await expect(accountChoice(/Secondary spending/, false)).toBeVisible();
    });

    test('says the bank accounts could not load, with no options, when they never loaded', async ({
      page,
      bankData,
    }) => {
      await bankData(COFFEE);
      await routeBankConnectionsApi(page, (route) => route.abort('failed'));
      await page.goto('/transactions');
      await expect(page.getByText('Coffee shop')).toBeVisible();
      await stopAnswering(page);
      await expect(offlineStatus(page)).toBeVisible();
      const filters = await filterPanel(page).open('Account');
      await expect(filters.getByRole('alert').getByRole('heading')).toHaveText(
        "Couldn't load bank accounts",
      );
      await expect(filters.locator('[aria-pressed]')).toHaveCount(0);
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
      const filters = await filterPanel(page).open('Account');
      await expect(filters.getByRole('button', {name: /Secondary spending/})).toBeVisible();

      failing = true;
      await refocus(page);
      await expect(filters.getByRole('alert').getByRole('heading')).toHaveText(
        "Couldn't load bank accounts",
      );
      await expect(offlineStatus(page)).toBeHidden();
      expect(
        await countAfterToasts(page, page.getByText('Something went wrong on our side.')),
      ).toBe(1);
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
    await loseConnection(page, `${API_URL}/**`, {error: 'internetdisconnected'});
    await refocus(page);
    await expect(offlineStatus(page)).toBeVisible();
    const savedAt = Date.now();

    await skipClock(online, '25:00:00');
    await expect(unreachableHeading(page)).toBeVisible();
    await expect(page.getByText('Coffee shop')).toBeHidden();
    await flushPersistence(online);
    const saved = await readSavedData(page);
    expect(
      saved?.clientState.queries.filter((query) => query.state.dataUpdatedAt <= savedAt) ?? [],
    ).toEqual([]);
    await expect(online).not.toHaveURL(LOGIN_PAGE);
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
    await page.addInitScript((key) => {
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

  test('data saved by another version of Wisp is not opened', async ({page, context, bankData}) => {
    await bankData(COFFEE);
    await saveTransactions(page);
    await page.addInitScript((key) => {
      const cache = JSON.parse(localStorage.getItem(key)!) as SavedData;
      localStorage.setItem(key, JSON.stringify({...cache, buster: 'another-version'}));
    }, SAVED_DATA_KEY);
    await context.setOffline(true);
    await page.reload();
    await expect(unreachableHeading(page)).toBeVisible();
    await expect(page.getByText('Coffee shop')).toBeHidden();
    expect(await readSavedData(page)).toBe(null);
  });

  test('does not cache API responses, session identifiers or arbitrary resources in the shell', async ({
    page,
    context,
    bankData,
  }) => {
    await bankData(COFFEE);
    await saveTransactions(page);
    let sessionsLoadedAt = Infinity;
    page.on('response', (response) => {
      if (response.url().endsWith('/auth/sessions')) sessionsLoadedAt = Date.now();
    });
    await page.goto('/settings/login');
    await expect(loginSettings(page).thisDevice).toBeVisible();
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
          path !== '/first-theme.js' &&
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
