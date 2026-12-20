import type {Page} from '@playwright/test';
import type {BankSyncRun, ErrorResponse, TestBankDataResponse} from '@wisp/contracts';

import {REFRESH_RESULT} from '../../data/bank-connection.data';
import {API_URL, accountsPage, expect, test} from '../../fixtures';
import {
  bankSync,
  fulfillJson,
  loseConnection,
  rateLimited,
  routeBankConnectionsApi,
} from '../../utils/api-mocks';
import {watchConnections} from '../../utils/bank-refresh';
import {countAfterToasts, toasts} from '../../utils/toasts';

const BANK = 'Example Bank';
const ACCOUNT = 'Example Checking';

function refreshOf(connection: TestBankDataResponse) {
  return `${API_URL}/bank-connections/${connection.connectionId}/refresh`;
}

async function expectOneToast(page: Page, text: string) {
  await expect(page.getByText('Too many requests', {exact: true})).toBeVisible();
  expect(await countAfterToasts(page, toasts(page))).toBe(1);
  await expect(toasts(page)).toContainText(text);
}

test.describe('refreshing a bank on opening', () => {
  // Playwright: page.route misses requests a service worker answers.
  test.use({serviceWorkers: 'block'});

  let connection: TestBankDataResponse;

  test.beforeEach(async ({bankData}) => {
    connection = await bankData({bankName: BANK, accounts: [{name: ACCOUNT}]});
  });

  for (const {name, status, message} of [
    {name: 'a concurrent synchronization', status: 409, message: 'A bank sync is already running.'},
    {
      name: 'an unauthorized bank connection',
      status: 409,
      message: "This bank connection isn't active. Reconnect the bank.",
    },
    {
      name: 'an unavailable API',
      status: 503,
      message: 'Wisp is temporarily unavailable. Try again.',
    },
  ]) {
    test(`keeps ${name} quiet without automatically retrying the refresh`, async ({page}) => {
      let requests = 0;
      let readsAtRefresh = Number.POSITIVE_INFINITY;
      await page.clock.install();
      const connections = await watchConnections(page);
      await bankSync(page, refreshOf(connection), (route) => {
        requests++;
        readsAtRefresh = connections.reads;
        return fulfillJson<ErrorResponse>(route, {statusCode: status, message}, status);
      });
      await page.goto('/accounts');
      await expect.poll(() => connections.reads > readsAtRefresh).toBe(true);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      await page.clock.runFor(60_000);
      expect(requests).toBe(1);
    });
  }

  test('reports a lost refresh response once and never replays it on reconnect', async ({page}) => {
    let requests = 0;
    let unreachable = false;
    await page.clock.install();
    await routeBankConnectionsApi(page, (route) =>
      unreachable ? route.abort('failed') : route.fallback(),
    );
    await loseConnection(page, `${API_URL}/health`, {when: () => unreachable});
    page.on('request', (request) => {
      if (request.url() !== refreshOf(connection)) return;
      requests++;
      unreachable = true;
    });
    await loseConnection(page, refreshOf(connection));
    await page.goto('/accounts');
    await expect.poll(() => requests).toBe(1);
    await expect(page.getByText("Can't reach Wisp")).toBeVisible();
    expect(await countAfterToasts(page, toasts(page))).toBe(1);
    await expect(page.getByRole('status').filter({hasText: /^Offline/})).toBeVisible();
    unreachable = false;
    await page.evaluate(() => window.dispatchEvent(new Event('online')));
    await page.clock.runFor(60_000);
    expect(requests).toBe(1);
    await page.reload();
    await expect.poll(() => requests).toBe(2);
  });

  test('shows an API request limit as one shared error toast with retry guidance', async ({
    page,
  }) => {
    await rateLimited(page, refreshOf(connection), {
      headers: {'Retry-After': '90'},
      body: {
        statusCode: 429,
        message:
          'Wisp is asking this bank for data too often right now. The next automatic sync waits until the limit has passed.',
        error: 'Too Many Requests',
        rateLimitSource: 'enable-banking',
        retryAfterSeconds: 90,
      },
    });
    await page.goto('/accounts');
    await expectOneToast(page, 'Try again in about 2 minutes.');
  });

  for (const {name, body, headers, guidance} of [
    {
      name: 'uses a readable Retry-After header before JSON retry timing',
      body: '{"retryAfterSeconds":90}',
      headers: {'Retry-After': '30', 'Access-Control-Expose-Headers': 'Retry-After'},
      guidance: 'Try again in about 30 seconds.',
    },
    {
      name: 'uses zero JSON retry timing',
      body: '{"retryAfterSeconds":0}',
      headers: undefined,
      guidance: 'Try again in about 1 second.',
    },
    ...[
      {
        name: 'an ordinary request limit',
        body: '{"statusCode":429,"message":"Too many requests. Try again later.","error":"Too Many Requests"}',
      },
      {name: 'malformed JSON', body: '{invalid'},
      {name: 'a null body', body: 'null'},
      {name: 'nonnumeric JSON retry timing', body: '{"retryAfterSeconds":"90"}'},
      {name: 'negative JSON retry timing', body: '{"retryAfterSeconds":-1}'},
      {name: 'nonfinite JSON retry timing', body: '{"retryAfterSeconds":1e400}'},
      {name: 'unsafe JSON retry timing', body: '{"retryAfterSeconds":1e30}'},
    ].map(({name, body}) => ({
      name: `uses generic retry guidance for ${name}`,
      body,
      headers: undefined,
      guidance: 'Try again later.',
    })),
  ]) {
    test(`${name} for a rate-limited refresh`, async ({page}) => {
      await bankSync(page, refreshOf(connection), (route) =>
        // eslint-disable-next-line wisp-playwright/typed-mock -- bodies off the contract on purpose: malformed JSON and retry timings no type can hold
        route.fulfill({status: 429, headers, contentType: 'application/json', body}),
      );
      await page.goto('/accounts');
      await expectOneToast(page, guidance);
    });
  }

  for (const outcome of ['conflict', 'FAILED', 'PARTIAL'] as const) {
    test(`shows expired consent discovered by a ${outcome} refresh and offers reconnecting`, async ({
      page,
    }) => {
      const connections = await watchConnections(page);
      await bankSync(page, refreshOf(connection), (route) => {
        connections.change = () => ({status: 'EXPIRED', syncStatus: 'EXPIRED'});
        const errorMessage = "Wisp's access to this bank has ended. Reconnect the bank.";
        return outcome === 'conflict'
          ? fulfillJson<ErrorResponse>(route, {statusCode: 409, message: errorMessage}, 409)
          : fulfillJson<BankSyncRun>(route, {
              ...REFRESH_RESULT,
              status: outcome,
              errorMessage,
              transactionsAdded: outcome === 'PARTIAL' ? 1 : 0,
            });
      });
      await page.goto('/accounts');
      const accounts = accountsPage(page);
      await expect(accounts.bank(BANK)).toContainText('Access expired');
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      await accounts.account(ACCOUNT).click();
      await expect(accounts.panel.getByRole('button', {name: 'Reconnect'})).toBeVisible();
    });
  }

  for (const status of ['FAILED', 'PARTIAL'] as const) {
    test(`keeps the bank rate limit of a ${status} refresh quiet without scheduling a retry`, async ({
      page,
    }) => {
      let requests = 0;
      let readsAtRefresh = Number.POSITIVE_INFINITY;
      await page.clock.install();
      const connections = await watchConnections(page);
      await bankSync(page, refreshOf(connection), (route) => {
        requests++;
        readsAtRefresh = connections.reads;
        return fulfillJson<BankSyncRun>(route, {
          ...REFRESH_RESULT,
          status,
          transactionsAdded: status === 'PARTIAL' ? 1 : 0,
          rateLimitSource: 'enable-banking',
          retryAfterSeconds: 120,
          errorMessage: 'Example bank request limit reached.',
        });
      });
      await page.goto('/accounts');
      await expect.poll(() => connections.reads > readsAtRefresh).toBe(true);
      expect(await countAfterToasts(page, toasts(page))).toBe(0);
      await page.clock.runFor(180_000);
      expect(requests).toBe(1);
    });
  }

  test('stays silent when the API skips a bank that synchronized moments ago', async ({page}) => {
    let requests = 0;
    let readsAtSkip = Number.POSITIVE_INFINITY;
    const connections = await watchConnections(page);
    await bankSync(page, refreshOf(connection), (route) => {
      requests++;
      readsAtSkip = connections.reads;
      return route.fulfill({status: 204, body: ''});
    });
    await page.goto('/accounts');
    await expect.poll(() => requests).toBe(1);
    await expect.poll(() => connections.reads).toBeGreaterThan(readsAtSkip);
    await expect(accountsPage(page).total).toBeVisible();
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
  });

  test('shows the balances a partial refresh saved without a toast', async ({page}) => {
    const connections = await watchConnections(page);
    await bankSync(page, refreshOf(connection), async (route) => {
      connections.change = (saved) => ({
        bankAccounts: saved.bankAccounts.map((account) => ({
          ...account,
          currentBalanceAmount: '2000.00',
          currentBalanceType: 'AVAILABLE',
          balanceSource: 'bank',
        })),
      });
      await fulfillJson<BankSyncRun>(route, {
        ...REFRESH_RESULT,
        status: 'PARTIAL',
        transactionsAdded: 1,
        errorMessage: 'Example account is unavailable.',
      });
    });
    await page.goto('/accounts');
    await expect(accountsPage(page).total).toContainText('2,000.00');
    expect(await countAfterToasts(page, toasts(page))).toBe(0);
  });
});
