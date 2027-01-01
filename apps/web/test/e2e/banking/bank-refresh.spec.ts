import type {Page} from '@playwright/test';
import {type QueryClient, QueryObserver} from '@tanstack/react-query';
import type {
  BankConnection,
  BankSyncRun,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {dashboardQueryKeys} from '../../../src/features/banking/api/aggregate-query-keys';
import {bankQueryKeys} from '../../../src/features/banking/api/query-keys';
import {recurringQueryKeys} from '../../../src/features/banking/api/recurring-query-keys';
import {REFRESH_RESULT, TARGET_ASPSP} from '../../data/bank-connection.data';
import {
  API_URL,
  APP_ORIGIN_HEADERS,
  accountsPage,
  createVerifiedAccount,
  expect,
  home,
  logIn,
  loginForm,
  loginSettings,
  settingsDialog,
  sidebar,
  test,
} from '../../fixtures';
import {
  bankSync,
  fulfillError,
  fulfillJson,
  holdRequests,
  rateLimited,
} from '../../utils/api-mocks';
import {chooseDeleteEverything} from '../../utils/bank-connections';
import {
  nextFrames,
  refreshedConnection,
  reopenTab,
  watchConnections,
} from '../../utils/bank-refresh';
import {runClock} from '../../utils/clock';
import {createHookHarness} from '../../utils/hook-harness';
import {countAfterToasts, toasts} from '../../utils/toasts';
import {LOGIN_PAGE} from '../../utils/url';

const BANK = 'Example Bank';
const ACCOUNT = 'Example Checking';

type BankData = (data: TestBankDataRequest) => Promise<TestBankDataResponse>;

const connect = (bankData: BankData, bankName = BANK, name = ACCOUNT) =>
  bankData({bankName, accounts: [{name}]});

function trackAborts(page: Page) {
  return page.addInitScript(() => {
    const fetch = window.fetch.bind(window);
    window.fetch = (input, init) => {
      const url = input instanceof Request ? input.url : String(input);
      if (url.endsWith('/refresh'))
        init?.signal?.addEventListener(
          'abort',
          () => {
            document.documentElement.dataset.refreshAborted = 'true';
          },
          {once: true},
        );
      return fetch(input, init);
    };
  });
}

test.describe('refreshing banks while the app is used', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block'});

  test('a removal still pending when the tab reopens keeps its bank from refreshing again and its dialog waiting', async ({
    page,
    bankData,
  }) => {
    const removing = await connect(bankData);
    const requests: string[] = [];
    let removalAttempts = 0;
    await page.emulateMedia({reducedMotion: 'reduce'});
    const connections = await watchConnections(page);
    await bankSync(page, '**/bank-connections/*/refresh', async (route) => {
      requests.push(refreshedConnection(route));
      await fulfillJson<BankSyncRun>(route, REFRESH_RESULT);
    });
    const removalUrl = `${API_URL}/bank-connections/${removing.connectionId}`;
    page.on('request', (request) => {
      if (request.url() !== removalUrl) return;
      expect(request.method()).toBe('DELETE');
      removalAttempts++;
    });
    const releaseRemoval = await holdRequests(page, removalUrl, {
      method: 'DELETE',
      times: 1,
      then: (route) => fulfillError(route, 503, 'Service unavailable'),
    });
    await page.goto('/accounts');
    await expect.poll(() => requests).toEqual([removing.connectionId]);

    const accounts = accountsPage(page);
    const dialog = page.getByRole('alertdialog').filter({hasText: 'Delete everything'});
    const removal = dialog.getByRole('button', {name: 'Deleting…'});
    await accounts.account(ACCOUNT).click();
    await accounts.removeBank(BANK).click();
    await chooseDeleteEverything(dialog);
    await dialog.getByRole('button', {name: 'Delete everything', exact: true}).click();
    try {
      await expect(removal).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      const before = connections.reads;
      await reopenTab(page);
      await expect.poll(() => connections.reads).toBeGreaterThan(before);
      await accounts.removeBank(BANK).focus();
      await page.keyboard.press('Enter');
      await expect(removal).toBeDisabled();
      await expect(accounts.removalChoice('Delete everything')).toBeChecked();
      expect(requests).toEqual([removing.connectionId]);
      await page.keyboard.press('Escape');
    } finally {
      releaseRemoval();
    }
    expect(removalAttempts).toBe(1);
  });

  test("a removal that completes during another bank's refresh keeps the account in view, then reads the connections once the refresh settles", async ({
    page,
    bankData,
  }) => {
    const removing = await connect(bankData);
    const requests: string[] = [];
    let releaseRefresh!: () => void;
    const refreshHeld = new Promise<void>((resolve) => (releaseRefresh = resolve));
    let removed = false;
    let secondBank: TestBankDataResponse | null = null;
    let releaseFirstRefresh!: () => void;
    const firstRefreshHeld = new Promise<void>((resolve) => (releaseFirstRefresh = resolve));
    await page.emulateMedia({reducedMotion: 'reduce'});
    const connections = await watchConnections(page);
    await bankSync(page, '**/bank-connections/*/refresh', async (route) => {
      const id = refreshedConnection(route);
      requests.push(id);
      if (id === removing.connectionId) await firstRefreshHeld;
      if (id === secondBank?.connectionId) await refreshHeld;
      await fulfillJson<BankSyncRun>(route, REFRESH_RESULT);
    });
    const removalUrl = `${API_URL}/bank-connections/${removing.connectionId}`;
    const releaseRemoval = await holdRequests(page, removalUrl, {
      method: 'DELETE',
      then: async (route) => {
        await route.fallback();
        removed = true;
      },
    });

    const accounts = accountsPage(page);
    const dialog = page.getByRole('alertdialog').filter({hasText: 'Delete everything'});
    const removal = dialog.getByRole('button', {name: 'Deleting…'});
    await page.goto('/accounts');
    let added: TestBankDataResponse;
    try {
      await expect.poll(() => requests).toEqual([removing.connectionId]);
      added = await connect(bankData, 'Example Second Bank', 'Example Savings');
      secondBank = added;
    } finally {
      releaseFirstRefresh();
    }
    await reopenTab(page);
    let readsBeforeSettle: number;
    try {
      await expect.poll(() => requests).toEqual([removing.connectionId, added.connectionId]);
      await accounts.account(ACCOUNT).click();
      await accounts.removeBank(BANK).click();
      await chooseDeleteEverything(dialog);
      await dialog.getByRole('button', {name: 'Delete everything', exact: true}).click();
      await expect(removal).toBeDisabled();
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
      await sidebar(page).link('Accounts').click();
      await accounts.account('Example Savings').click();
      await expect(page).toHaveURL(
        new RegExp(`/accounts\\?accountId=${added.bankAccounts[0].id}$`),
      );
      releaseRemoval();
      await expect(page.getByText('Bank connection deleted', {exact: true})).toBeVisible();
      await expect.poll(() => removed).toBe(true);
      await nextFrames(page);
      await expect(page).toHaveURL(
        new RegExp(`/accounts\\?accountId=${added.bankAccounts[0].id}$`),
      );
      readsBeforeSettle = connections.reads;
    } finally {
      releaseRemoval();
      releaseRefresh();
    }
    await expect.poll(() => connections.reads).toBeGreaterThan(readsBeforeSettle);
    await expect(accounts.panel).toContainText('Example Second Bank');
    await nextFrames(page);
    expect(requests).toEqual([removing.connectionId, added.connectionId]);
  });

  test('a bank deleted while another refreshes is passed over, and the remaining bank is asked once the new list arrives', async ({
    page,
    bankData,
  }) => {
    const remaining = await connect(bankData, 'Example Third Bank', 'Example Joint');
    await connect(bankData);
    const refreshing = await connect(bankData, 'Example Second Bank', 'Example Savings');
    const requests: string[] = [];
    await page.emulateMedia({reducedMotion: 'reduce'});
    await bankSync(page, '**/bank-connections/*/refresh', async (route) => {
      requests.push(refreshedConnection(route));
      await fulfillJson<BankSyncRun>(route, REFRESH_RESULT);
    });
    const refreshUrl = `${API_URL}/bank-connections/${refreshing.connectionId}/refresh`;
    const releaseRefresh = await holdRequests(page, refreshUrl, {method: 'POST'});
    let releaseList: (() => void) | undefined;
    try {
      await page.goto('/accounts');
      await expect.poll(() => releaseRefresh.held).toHaveLength(1);

      const accounts = accountsPage(page);
      const dialog = page.getByRole('alertdialog').filter({hasText: 'Delete everything'});
      await accounts.account(ACCOUNT).click();
      await accounts.removeBank(BANK).click();
      await chooseDeleteEverything(dialog);
      releaseList = await holdRequests(page, `${API_URL}/bank-connections`, {method: 'GET'});
      await dialog.getByRole('button', {name: 'Delete everything', exact: true}).click();
      await expect(toasts(page)).toContainText('Bank connection deleted');

      await accounts.account('Example Savings').click();
      await accounts.removeBank('Example Second Bank').click();
      const syncing = dialog.getByRole('status').filter({hasText: 'Bank sync is in progress'});
      await expect(syncing).toBeVisible();
      releaseRefresh();
      await expect(syncing).toBeHidden();
      await expect(dialog).toBeVisible();
      releaseList();
      await expect.poll(() => requests).toContain(remaining.connectionId);
      expect(requests).toEqual([refreshing.connectionId, remaining.connectionId]);
    } finally {
      releaseRefresh();
      releaseList?.();
    }
  });

  test('cancels foreground refresh at logout intent and discards its late response body', async ({
    page,
    bankData,
  }) => {
    const connection = await connect(bankData);
    await page.addInitScript(() => {
      const fetch = window.fetch.bind(window);
      window.fetch = async (...args) => {
        const input = args[0];
        const url = input instanceof Request ? input.url : String(input);
        if (url.endsWith('/refresh'))
          args[1]?.signal?.addEventListener(
            'abort',
            () => {
              document.documentElement.dataset.refreshAborted = 'true';
            },
            {once: true},
          );
        const response = await fetch(...args);
        if (response.url.endsWith('/refresh') && response.status === 429) {
          const readJson = response.json.bind(response);
          response.json = async () => {
            document.documentElement.dataset.refreshBody = 'pending';
            await new Promise<void>((resolve) =>
              window.addEventListener('release-refresh-body', () => resolve(), {once: true}),
            );
            try {
              const body: unknown = await readJson();
              return body;
            } finally {
              document.documentElement.dataset.refreshBody = 'read';
            }
          };
        }
        return response;
      };
    });
    await rateLimited(page, `${API_URL}/bank-connections/${connection.connectionId}/refresh`, {
      body: {statusCode: 429, message: 'Too Many Requests', retryAfterSeconds: 90},
    });
    const releaseLogout = await holdRequests(page, `${API_URL}/auth/logout`);
    await page.goto('/accounts');
    try {
      await expect(page.locator('html')).toHaveAttribute('data-refresh-body', 'pending');
      await settingsDialog(page).logOut();
      await expect(page.locator('html')).toHaveAttribute('data-refresh-aborted', 'true');
    } finally {
      releaseLogout();
      await page.evaluate(() => window.dispatchEvent(new Event('release-refresh-body')));
    }
    await expect(page).toHaveURL(LOGIN_PAGE);
    await expect(page.locator('html')).toHaveAttribute('data-refresh-body', 'read');
    await nextFrames(page);
    expect(await countAfterToasts(page, page.getByText('Too many requests', {exact: true}))).toBe(
      0,
    );
  });

  test('opens saved bank data offline without replaying refresh work on reconnect', async ({
    page,
    bankData,
  }) => {
    const connection = await connect(bankData);
    let requests = 0;
    await page.clock.install();
    await bankSync(
      page,
      `${API_URL}/bank-connections/${connection.connectionId}/refresh`,
      (route) => {
        requests++;
        return fulfillJson<BankSyncRun>(route, REFRESH_RESULT);
      },
    );
    await page.goto('/accounts');
    const card = accountsPage(page).account(ACCOUNT);
    await expect.poll(() => requests).toBe(1);
    await expect(card).toBeVisible();
    await page.clock.runFor(1100);
    await expect
      .poll(() => page.evaluate(() => !!localStorage.getItem('wisp-offline-cache')))
      .toBe(true);
    await page.addInitScript(() => {
      Object.defineProperty(navigator, 'onLine', {value: false, configurable: true});
    });
    const release = await holdRequests(page, `${API_URL}/accounts/me`);
    await page.reload();
    await expect(card).toBeVisible();
    await expect(page.getByRole('status').filter({hasText: /^Offline/})).toBeVisible();
    expect(requests).toBe(1);
    await page.evaluate(() => {
      Object.defineProperty(navigator, 'onLine', {value: true, configurable: true});
      window.dispatchEvent(new Event('online'));
    });
    try {
      await expect.poll(() => release.held.length > 0).toBe(true);
      expect(requests).toBe(1);
      await expect(card).toBeVisible();
    } finally {
      release();
    }
    await page.clock.resume();
    await expect(page.getByRole('status').filter({hasText: /^Offline/})).toHaveCount(0);
    await runClock(page, 60_000);
    expect(requests).toBe(1);
    await reopenTab(page);
    await expect.poll(() => requests).toBe(2);
  });

  test('refreshes the next signed-in account without dispatching the previous account tail', async ({
    page,
    bankData,
    playwright,
  }) => {
    const tail = await connect(bankData, 'Example Second Bank', 'Example Savings');
    const first = await connect(bankData);
    const other = await playwright.request.newContext();
    const nextAccount = await createVerifiedAccount(other);
    await logIn(other, nextAccount);
    const created = await other.post(`${API_URL}/test-data/bank-connections`, {
      data: {bankName: 'Example Next Bank', accounts: [{name: 'Example Next Checking'}]},
      headers: APP_ORIGIN_HEADERS,
    });
    expect(created.status()).toBe(201);
    const next = (await created.json()) as TestBankDataResponse;
    await other.dispose();

    const requests: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await bankSync(page, '**/bank-connections/*/refresh', async (route) => {
      const id = refreshedConnection(route);
      requests.push(id);
      if (id === first.connectionId) await held;
      await fulfillJson<BankSyncRun>(route, REFRESH_RESULT);
    });
    await page.goto('/accounts');
    await expect.poll(() => requests).toEqual([first.connectionId]);
    try {
      await settingsDialog(page).logOut();
      await expect(page).toHaveURL(LOGIN_PAGE);
      const login = loginForm(page);
      await login.email.fill(nextAccount.email);
      await login.password.fill(nextAccount.password);
      await login.submit.click();
      await loginSettings(page).open();
      await expect(loginSettings(page).email).toContainText(nextAccount.email);
      await expect.poll(() => requests).toEqual([first.connectionId, next.connectionId]);
      await settingsDialog(page).close.click();
      await sidebar(page).link('Accounts').click();
      await expect(accountsPage(page).account('Example Next Checking')).toBeVisible();
    } finally {
      release();
    }
    expect(requests).toEqual([first.connectionId, next.connectionId]);
    expect(requests).not.toContain(tail.connectionId);
  });

  const BEFORE = '2026-10-01T00:00:00.000Z';
  for (const [name, status, syncedAfter] of [
    ['succeeded', 'SUCCEEDED', '2026-10-02T00:00:00.000Z'],
    ['failed', 'FAILED', BEFORE],
  ] as const) {
    test(`reloads Home once after ${name} refreshes of every connection on opening`, async ({
      page,
      bankData,
    }) => {
      const second = await connect(bankData, 'Example Second Bank', 'Example Savings');
      const ids = [(await connect(bankData)).connectionId, second.connectionId];
      const syncedAt = new Map<string, string>(ids.map((id) => [id, BEFORE]));
      const connections = await watchConnections(page);
      connections.change = (connection) => ({lastSyncedAt: syncedAt.get(connection.id)!});
      let reviewCountReads = 0;
      page.on('request', (request) => {
        if (request.url() === `${API_URL}/bank-transactions/review-counts`) reviewCountReads++;
      });
      const requests: string[] = [];
      const releases = new Map<string, () => void>();
      const held = new Map(
        ids.map((id) => [id, new Promise<void>((resolve) => releases.set(id, resolve))]),
      );
      await bankSync(page, '**/bank-connections/*/refresh', async (route) => {
        const id = refreshedConnection(route);
        requests.push(id);
        await held.get(id);
        syncedAt.set(id, syncedAfter);
        await fulfillJson<BankSyncRun>(route, {...REFRESH_RESULT, status});
      });
      await page.goto('/');
      const [firstId, secondId] = ids;
      let readsBeforeRun: number;
      try {
        await expect.poll(() => requests).toEqual([firstId]);
        await expect.poll(() => reviewCountReads).toBe(1);
        await expect(home(page).balance).toContainText('Example Savings');
        readsBeforeRun = connections.reads;
        releases.get(firstId)!();
        await expect.poll(() => requests).toEqual([firstId, secondId]);
        expect(reviewCountReads).toBe(1);
        expect(connections.reads).toBe(readsBeforeRun);
      } finally {
        releases.forEach((release) => release());
      }
      await expect.poll(() => reviewCountReads).toBe(2);
      expect(connections.reads).toBe(readsBeforeRun + 1);
      await nextFrames(page);
      expect(reviewCountReads).toBe(2);
    });
  }

  test('cancels hidden foreground work and reads current connection state on reopening', async ({
    page,
    bankData,
  }) => {
    await trackAborts(page);
    const expired = await connect(bankData, 'Example Second Bank', 'Example Savings');
    const running = await connect(bankData);
    const connections = await watchConnections(page);
    const requests: string[] = [];
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await bankSync(page, '**/bank-connections/*/refresh', async (route) => {
      const id = refreshedConnection(route);
      requests.push(id);
      if (id === running.connectionId) await held;
      await fulfillJson<BankSyncRun>(route, REFRESH_RESULT);
    });
    await page.goto('/accounts');
    await expect.poll(() => requests).toEqual([running.connectionId]);
    try {
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {value: 'hidden', configurable: true});
        window.dispatchEvent(new Event('visibilitychange'));
      });
      await expect(page.locator('html')).toHaveAttribute('data-refresh-aborted', 'true');
      expect(requests).toEqual([running.connectionId]);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      await expect(page.getByRole('status').filter({hasText: /^Offline/})).toHaveCount(0);

      const coolingDown = await connect(bankData, 'Example Third Bank', 'Example Card');
      const added = await connect(bankData, 'Example Fourth Bank', 'Example Joint');
      const changes = new Map<string, Partial<BankConnection>>([
        [running.connectionId, {syncStatus: 'RUNNING'}],
        [expired.connectionId, {status: 'EXPIRED'}],
        [
          coolingDown.connectionId,
          {syncStatus: 'RATE_LIMITED', nextSyncAt: '2999-01-01T00:00:00.000Z'},
        ],
      ]);
      connections.change = (connection) => changes.get(connection.id) ?? {};
      const readsBefore = connections.reads;
      await page.evaluate(() => {
        Object.defineProperty(document, 'visibilityState', {value: 'visible', configurable: true});
        window.dispatchEvent(new Event('visibilitychange'));
        window.dispatchEvent(new Event('visibilitychange'));
      });
      await expect.poll(() => requests).toEqual([running.connectionId, added.connectionId]);
      expect(connections.reads).toBeGreaterThan(readsBefore);
    } finally {
      release();
    }
  });

  test('refreshes once per visible opening and retries a failed bank on reopening', async ({
    page,
    bankData,
  }) => {
    const connection = await connect(bankData);
    let requests = 0;
    let readsAtRefresh = Number.POSITIVE_INFINITY;
    const connections = await watchConnections(page);
    await bankSync(
      page,
      `${API_URL}/bank-connections/${connection.connectionId}/refresh`,
      (route) => {
        requests++;
        readsAtRefresh = connections.reads;
        return fulfillJson<BankSyncRun>(
          route,
          requests === 1
            ? {
                ...REFRESH_RESULT,
                status: 'FAILED',
                transactionsAdded: 0,
              }
            : REFRESH_RESULT,
        );
      },
    );
    await page.goto('/accounts');
    const card = accountsPage(page).account(ACCOUNT);
    await expect.poll(() => connections.reads > readsAtRefresh).toBe(true);
    expect(requests).toBe(1);
    await page.evaluate(() => {
      window.dispatchEvent(new Event('focus'));
      window.dispatchEvent(new Event('online'));
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await sidebar(page).settings.click();
    await settingsDialog(page).close.click();
    await sidebar(page).link('Accounts').click();
    await expect(card).toBeVisible();
    expect(requests).toBe(1);
    await reopenTab(page);
    await expect.poll(() => requests).toBe(2);
  });
});

test.describe('bank-derived caches', () => {
  test.use({storageState: {cookies: [], origins: []}});

  test('bank-derived invalidation updates every bank-derived cache and reuses fresh supported banks', async () => {
    const {client, load} = createHookHarness({});
    const keys = [
      bankQueryKeys.transactions({cashFlows: ['SPENDING']}, undefined),
      bankQueryKeys.transaction('example-transaction'),
      dashboardQueryKeys.scopedCategories('2026-10-01', {accounts: undefined, period: undefined}),
      dashboardQueryKeys.balanceTrend('month', '2026-01-01', '2026-10-01', '2026-10-01', {}),
      dashboardQueryKeys.cashFlow('month', '2026-01-01', '2026-10-01', '2026-10-01'),
      dashboardQueryKeys.reviewCounts,
      recurringQueryKeys.lists('2026-10-01'),
    ];
    keys.forEach((key) => client.setQueryData(key, {revision: 0}));
    client.setQueryData(bankQueryKeys.supportedBanks, [TARGET_ASPSP]);
    let catalogReads = 0;
    const catalogObserver = new QueryObserver(client, {
      queryKey: bankQueryKeys.supportedBanks,
      staleTime: 60 * 60_000,
      queryFn: () => {
        catalogReads++;
        return Promise.resolve([TARGET_ASPSP]);
      },
    });
    const unsubscribeCatalog = catalogObserver.subscribe(() => {});
    const unrelated = ['example-unrelated'];
    client.setQueryData(unrelated, {revision: 0});
    let reads = 0;
    const observer = new QueryObserver(client, {
      queryKey: dashboardQueryKeys.reviewCounts,
      queryFn: () => Promise.resolve({revision: ++reads}),
    });
    const unsubscribe = observer.subscribe(() => {});
    try {
      const {invalidateBankDerivedData} = load(
        'src/features/banking/api/invalidate-bank-derived-data.ts',
      ) as {invalidateBankDerivedData: (client: QueryClient) => Promise<unknown>};
      await invalidateBankDerivedData(client);
      expect(catalogReads).toBe(0);
      expect(client.getQueryState(bankQueryKeys.supportedBanks)?.isInvalidated).toBe(false);
      expect(client.getQueryData(dashboardQueryKeys.reviewCounts)).toEqual({revision: 1});
      for (const key of keys.filter((key) => key !== dashboardQueryKeys.reviewCounts))
        expect(client.getQueryState(key)?.isInvalidated, JSON.stringify(key)).toBe(true);
      expect(client.getQueryState(unrelated)?.isInvalidated).toBe(false);
    } finally {
      unsubscribeCatalog();
      unsubscribe();
      client.clear();
    }
  });
});
