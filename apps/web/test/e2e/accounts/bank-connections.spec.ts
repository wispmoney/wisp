import type {Page, Route} from '@playwright/test';
import type {
  Account,
  BankConnection,
  BankConnectionAspsp,
  BankConnectionAuthorizationResponse,
  BankLogo,
  BankSyncRun,
  TestBankAccountInput,
  TestBankDataRequest,
  UpdateBankAccountRequest,
} from '@wisp/contracts';

import {REFRESH_RESULT} from '../../data/bank-connection.data';
import {API_URL, APP_ORIGIN_HEADERS, accountsPage, addDataPage, expect, test} from '../../fixtures';
import {
  bankProvider,
  bankSync,
  errorReply,
  fulfillError,
  fulfillJson,
  fulfillRedirect,
  holdRequests,
  mockApi,
  mockBankRefresh,
  stackSetting,
  transformBankConnections,
} from '../../utils/api-mocks';
import {chooseDeleteEverything, expectLogoPlate} from '../../utils/bank-connections';
import {connectThroughPicker} from '../../utils/bank-picker';
import {watchConnections} from '../../utils/bank-refresh';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectTheme,
  heightsOf,
  layoutShifts,
  linesOf,
  storeTheme,
} from '../../utils/layout';
import {themeColour} from '../../utils/panel-chart';
import {exampleNlIban} from '../../utils/statement-files';
import {countAfterToasts, toasts} from '../../utils/toasts';

const BANK = 'Example Bank';
const PROVIDER = 'https://enablebanking.test';
const SYNC_IN_PROGRESS_REMOVAL =
  'Bank sync is in progress. Wait for it to finish before removing this connection.';
const NOT_FINISHED = {status: 'PENDING_AUTHORIZATION'} as const;
const HOUR = 60 * 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();

const checking: TestBankAccountInput = {
  name: 'Example Checking',
  cashAccountType: 'CACC',
  iban: exampleNlIban(1234),
  balance: '1234.56',
};
const savings: TestBankAccountInput = {
  name: 'Example Savings',
  cashAccountType: 'SVGS',
  iban: exampleNlIban(5678),
  balance: '100.44',
};
const bank = (request: Partial<TestBankDataRequest> = {}): TestBankDataRequest => ({
  bankName: BANK,
  accounts: [checking, savings],
  ...request,
});

async function removeConnection(page: Page, connectionId: string) {
  const removed = await page.request.delete(`${API_URL}/bank-connections/${connectionId}`, {
    data: {confirmation: 'DELETE'},
    headers: APP_ORIGIN_HEADERS,
  });
  expect(removed.ok()).toBe(true);
}

async function withoutBankSync(page: Page) {
  await stackSetting(
    page,
    `${API_URL}/accounts/me`,
    async (route) => {
      const response = await route.fetch();
      const account = (await response.json()) as Account;
      await fulfillJson<Account>(route, {...account, bankSyncEnabled: false}, response);
    },
    {method: 'GET'},
  );
}

function trackBankRequests(page: Page) {
  const paths: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (url.origin !== API_URL) return;
    if (/^\/bank-connections\/(aspsps|authorize|[^/]+\/refresh)$/.test(url.pathname))
      paths.push(url.pathname);
  });
  return paths;
}

// Playwright: page.route misses requests a service worker answers.
test.use({serviceWorkers: 'block'});

test.describe('a bank that needs attention', () => {
  test.beforeEach(async ({page}) => {
    await mockBankRefresh(page);
  });

  for (const {syncStatus, label, detail, inList, reconnect} of [
    {
      syncStatus: 'FAILED',
      label: "Couldn't sync",
      detail: 'no updates since 1 Jan 2020 · Wisp keeps trying',
      inList: "Couldn't sync · Wisp keeps trying",
      reconnect: false,
    },
    {
      syncStatus: 'PARTIAL',
      label: "Couldn't get everything yet",
      detail: 'no updates since 1 Jan 2020 · Wisp keeps trying',
      inList: "Couldn't get everything yet · Wisp keeps trying",
      reconnect: false,
    },
    {
      syncStatus: 'RATE_LIMITED',
      label: 'The bank limits syncing',
      detail: 'no updates since 1 Jan 2020 · Wisp keeps trying',
      inList: 'The bank limits syncing · Wisp keeps trying',
      reconnect: false,
    },
    {
      syncStatus: 'EXPIRED',
      label: 'Access has ended',
      detail: 'no updates since 1 Jan 2020',
      inList: 'Access has ended',
      reconnect: true,
    },
  ] as const) {
    test(`names the ${syncStatus} sync problem at the bank, and with its last successful sync in the open account`, async ({
      page,
      bankData,
    }) => {
      await bankData(bank({syncStatus, syncedAt: '2020-01-01T12:00:00.000Z'}));
      await page.goto('/accounts');
      const accounts = accountsPage(page);
      const region = accounts.bank(BANK);
      await expect(region.getByText(inList, {exact: true})).toBeVisible();
      await expect(accounts.main.getByText(label, {exact: true})).toHaveCount(1);
      await expect(region.getByRole('button', {name: 'Reconnect'})).toHaveCount(reconnect ? 1 : 0);
      await expect(accounts.attention).toHaveText('1 bank needs attention');
      const colour = await themeColour(page, reconnect ? 'negative' : 'attention');
      await expect(accounts.attention.locator('svg')).toHaveCSS('color', colour);

      await page.setViewportSize({width: 1480, height: 900});
      await accounts.account('Example Checking').click();
      const {panel} = accounts;
      await expect(accounts.property('Status')).toHaveText(label);
      const reason = panel.getByText(`${label} · ${detail}`);
      await expect(reason).toBeVisible();
      for (const place of [region, reason, accounts.property('Status')])
        await expect(place.getByText(label, {exact: true})).toHaveCSS('color', colour);
      await expect(reason).toHaveCSS('color', await themeColour(page, 'ink-quiet'));
      await expect(reason.locator('..').locator('svg')).toHaveCSS('color', colour);
      await expect(panel.getByRole('button', {name: 'Reconnect'})).toHaveCount(reconnect ? 1 : 0);
      await animationsSettled(panel);
      expect(new Set(await heightsOf(panel.locator('dl'))).size).toBe(1);
    });
  }

  test('asks to reconnect once the bank’s consent has ended', async ({page, bankData}) => {
    await bankData(bank({consentValidUntil: '2020-01-01T00:00:00.000Z'}));
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    await expect(accounts.bank(BANK).getByText('Access has ended', {exact: true})).toBeVisible();
    await accounts.account('Example Checking').click();
    await expect(accounts.panel.getByRole('button', {name: 'Reconnect'})).toBeVisible();
  });

  test('every bank that needs attention is counted and has its line with Reconnect, also without an account to show', async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    await bankData(bank({status: 'EXPIRED'}));
    const second = await bankData(bank({bankName: 'Example Second Bank', status: 'EXPIRED'}));
    const allHidden = await bankData(
      bank({
        bankName: 'Example Savings Bank',
        status: 'EXPIRED',
        accounts: [{...savings, hidden: true}],
      }),
    );
    const unfinished = await bankData(bank({bankName: 'Example New Bank'}));
    await transformBankConnections(page, (all) =>
      all.map((one) =>
        one.id === unfinished.connectionId ? {...one, ...NOT_FINISHED, bankAccounts: []} : one,
      ),
    );
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    await expect(accounts.attention).toHaveAccessibleName('4 banks need attention');
    await expect(accounts.attention).toHaveText('4 banks need attention');
    expect((await boxOf(accounts.attention)).width).toBeLessThan(80);
    await expect(accounts.main.getByText('Access has ended', {exact: true})).toHaveCount(3);
    await expect(
      accounts.bank('Example New Bank').getByText('Connection not finished', {exact: true}),
    ).toBeVisible();
    for (const name of [BANK, 'Example Second Bank', 'Example Savings Bank', 'Example New Bank'])
      await expect(accounts.bank(name).getByRole('button', {name: 'Reconnect'})).toBeVisible();
    await expectNoHorizontalOverflow(page);

    await removeConnection(page, second.connectionId);
    await removeConnection(page, allHidden.connectionId);
    await removeConnection(page, unfinished.connectionId);
    await page.reload();
    await expect(accounts.attention).toHaveText('1 bank needs attention');
    await expect(accounts.bank(BANK).getByRole('button', {name: 'Reconnect'})).toBeVisible();
  });

  test('a bank that fails to sync and whose access ends soon says both, in the list and in its open account', async ({
    page,
    bankData,
  }) => {
    await bankData(
      bank({
        syncStatus: 'FAILED',
        syncedAt: '2020-01-01T12:00:00.000Z',
        consentValidUntil: new Date(Date.now() + 5 * 24 * HOUR).toISOString(),
      }),
    );
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    await expect(accounts.bank(BANK)).toContainText(
      /Couldn't sync\s· Wisp keeps tryingAccess ends in 5 daysReconnect/,
    );
    await expect(accounts.attention).toHaveText('1 bank needs attention');
    const inList = accounts.bank(BANK);
    for (const width of [360, 390, 1480]) {
      await page.setViewportSize({width, height: 844});
      const [first, last, reconnect] = await Promise.all(
        [
          inList.getByText("Couldn't sync · Wisp keeps trying"),
          inList.getByText('Access ends in 5 days'),
          inList.getByRole('button', {name: 'Reconnect'}),
        ].map(boxOf),
      );
      const between = last.y - first.y - first.height;
      expect(between, `at ${width} px`).toBeGreaterThanOrEqual(5);
      expect(between, `at ${width} px`).toBeLessThan(last.height);
      expect(last.x).toBe(first.x);
      const middle = reconnect.y + reconnect.height / 2;
      expect(middle, `at ${width} px`).toBeGreaterThan(first.y + first.height / 2);
      expect(middle, `at ${width} px`).toBeLessThan(last.y);
    }
    await accounts.account('Example Checking').click();
    const failed = accounts.panel.getByText("Couldn't sync · no updates since 1 Jan 2020");
    const ending = accounts.panel.getByText('Access ends in 5 days · reconnect');
    await expect(failed).toBeVisible();
    await expect(ending).toBeVisible();
    const [above, below] = [await boxOf(failed), await boxOf(ending)];
    expect(below.y - above.y - above.height).toBeGreaterThanOrEqual(6);
    await expect(accounts.panel.getByRole('button', {name: 'Reconnect'})).toHaveCount(1);
  });

  test('on a phone, what is wrong with a bank stands on one line beside its button', async ({
    page,
    bankData,
  }) => {
    const soon = new Date(Date.now() + 5 * 24 * HOUR).toISOString();
    const since = {syncedAt: '2020-01-01T12:00:00.000Z'};
    const lines = [
      {says: 'Access has ended', request: {status: 'EXPIRED'}},
      {says: 'Access ends in 5 days', request: {consentValidUntil: soon}},
      {says: 'Connection not finished', request: {}},
      {says: "Couldn't sync · Wisp keeps trying", request: {syncStatus: 'FAILED', ...since}},
      {
        says: "Couldn't get everything yet · Wisp keeps trying",
        request: {syncStatus: 'PARTIAL', ...since},
      },
      {
        says: 'The bank limits syncing · Wisp keeps trying',
        request: {syncStatus: 'RATE_LIMITED', ...since},
      },
    ] satisfies {says: string; request: Partial<TestBankDataRequest>}[];
    for (const [index, {request}] of lines.entries())
      await bankData(bank({bankName: `Example Bank ${index + 1}`, ...request}));
    await transformBankConnections(page, (all) =>
      all.map((one) => (one.aspspName === 'Example Bank 3' ? {...one, ...NOT_FINISHED} : one)),
    );
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    for (const width of [390, 360]) {
      await page.setViewportSize({width, height: 844});
      for (const [index, {says}] of lines.entries()) {
        const line = accounts.bank(`Example Bank ${index + 1}`).getByText(says);
        expect(await linesOf(line), `at ${width} px`).toEqual([says]);
      }
      for (const index of [1, 2, 3]) {
        const region = accounts.bank(`Example Bank ${index}`);
        const reconnect = await boxOf(region.getByRole('button', {name: 'Reconnect'}));
        const words = await boxOf(region.getByText(lines[index - 1].says));
        expect(reconnect.x).toBeGreaterThan(words.x + words.width - 1);
        expect(reconnect.y).toBeLessThan(words.y);
      }
    }
  });
});

test.describe('a bank sync that is fine for now', () => {
  test.beforeEach(async ({page}) => {
    await mockBankRefresh(page);
  });

  for (const syncStatus of ['FAILED', 'PARTIAL', 'RATE_LIMITED'] as const) {
    for (const {since, syncedAt, named} of [
      {since: 'the last successful sync', syncedAt: ago(23 * HOUR), named: 0},
      {
        since: 'connecting a bank that never fully synced',
        syncedAt: null,
        named: Number(syncStatus === 'FAILED'),
      },
    ]) {
      test(`${named ? 'names' : 'keeps quiet'} a ${syncStatus} sync within a day of ${since}, and counts no bank in need`, async ({
        page,
        bankData,
      }) => {
        await bankData(bank({syncStatus, syncedAt}));
        await page.goto('/accounts');
        const accounts = accountsPage(page);
        await expect(accounts.totalFigure).toHaveText('€1,335.00');
        await expect(
          accounts.main.getByText(/^(Couldn't sync|Couldn't get everything|The bank limits)/),
        ).toHaveCount(named);
        await expect(accounts.attention).toHaveCount(0);
        await expect(
          page
            .getByRole('navigation', {name: 'Primary'})
            .getByRole('link', {name: 'Accounts', exact: true}),
        ).toBeVisible();
      });
    }
  }

  for (const syncStatus of ['QUEUED', 'RUNNING'] as const) {
    test(`keeps ${syncStatus} automatic sync silent while polling`, async ({page, bankData}) => {
      const {connectionId, bankAccounts} = await bankData(bank({syncStatus, syncedAt: ago(HOUR)}));
      await page.clock.install();
      await page.goto('/accounts');
      const accounts = accountsPage(page);
      await expect(accounts.totalFigure).toHaveText('€1,335.00');
      const renamed = await page.request.patch(
        `${API_URL}/bank-connections/${connectionId}/accounts/${bankAccounts[0].id}`,
        {
          data: {alias: 'Example Renamed'} satisfies UpdateBankAccountRequest,
          headers: APP_ORIGIN_HEADERS,
        },
      );
      expect(renamed.ok()).toBe(true);
      await page.clock.runFor(5_000);
      await page.clock.resume();
      await expect(accounts.account('Example Renamed')).toBeVisible();
      await expect(accounts.attention).toHaveCount(0);
      await expect(
        accounts.main.getByText(/^(Couldn't sync|Couldn't get everything|The bank limits)/),
      ).toHaveCount(0);
    });
  }
});

test('reconnects an expired bank from its problem line after a failed start, and from its panel, offline and after a failed start there too', async ({
  page,
  context,
  bankData,
}) => {
  await mockBankRefresh(page);
  const expired = await bankData(bank({status: 'EXPIRED'}));
  const authorizations: unknown[] = [];
  await bankProvider(page, `${API_URL}/bank-connections/authorize`, async (route) => {
    authorizations.push(route.request().postDataJSON());
    await fulfillJson<BankConnectionAuthorizationResponse>(
      route,
      {authorizationUrl: `${PROVIDER}/consent`},
      201,
    );
  });
  await errorReply(page, `${API_URL}/bank-connections/authorize`, {
    times: 1,
    body: {statusCode: 500, message: 'Internal server error'},
  });
  // Enable Banking: its callback sends the owner straight back once it has the consent.
  await bankProvider(page, `${PROVIDER}/consent`, async (route) => {
    await removeConnection(page, expired.connectionId);
    await bankData(bank({syncStatus: 'SUCCEEDED'}));
    await fulfillRedirect(route, new URL('/accounts?result=connected', page.url()).toString());
  });
  await page.goto('/accounts');

  const accounts = accountsPage(page);
  const region = accounts.bank(BANK);
  await expect(region.getByText('Access has ended', {exact: true})).toBeVisible();
  await region.getByRole('button', {name: 'Reconnect'}).click();
  const startFailed = toasts(page).filter({hasText: "Couldn't reconnect the bank"});
  await expect(startFailed).toHaveText("Couldn't reconnect the bankTry again.");
  expect(await countAfterToasts(page, startFailed)).toBe(1);

  await accounts.account('Example Checking').click();
  const reconnect = accounts.panel.getByRole('button', {name: 'Reconnect'});
  await context.setOffline(true);
  await expect(accounts.panel.getByRole('button', {name: /Connect to reconnect/})).toBeDisabled();
  await expect(accounts.hideSwitch).toBeDisabled();
  await context.setOffline(false);
  await errorReply(page, `${API_URL}/bank-connections/authorize`, {
    times: 1,
    body: {statusCode: 500, message: 'Internal server error'},
  });
  await reconnect.click();
  await expect(
    accounts.panel.getByRole('alert').filter({hasText: "Couldn't reconnect the bank"}),
  ).toBeVisible();
  await accounts.panel.getByRole('button', {name: 'Try again'}).click();
  await expect(addDataPage(page).heading(`${BANK} connected`)).toBeFocused();
  await addDataPage(page).root.getByRole('button', {name: 'Back to Accounts'}).click();
  await expect(page).toHaveURL(/\/accounts\?accountId=[\w-]+$/);
  expect(authorizations).toEqual([{aspspName: BANK, aspspCountry: 'NL'}]);
  await expect(accounts.account('Example Checking')).toBeVisible();
  await expect(accounts.attention).toHaveCount(0);
  await expect(accounts.main.getByText('Access has ended', {exact: true})).toHaveCount(0);
});

test('returns to the installed app after bank authorization', async ({
  page,
  context,
  freshAccount: _account,
  bankData,
}) => {
  await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [
    {name: BANK, country: 'NL', logoUrl: 'https://enablebanking.com/brands/NL/Example-Bank/'},
  ]);
  await page.goto('/accounts');
  const authorizationUrl = 'https://bank.example.test/mock-bank-authorization';
  const callbackUrl = new URL('./accounts?result=connected', page.url()).toString();
  await mockApi<BankConnectionAuthorizationResponse>(
    page,
    '**/bank-connections/authorize',
    {authorizationUrl},
    201,
  );
  await bankProvider(context, '**/mock-bank-authorization', async (route) => {
    await bankData(bank({syncStatus: 'SUCCEEDED'}));
    await fulfillRedirect(route, callbackUrl);
  });
  let popupOpened = false;
  page.on('popup', () => {
    popupOpened = true;
  });

  await connectThroughPicker(page, {name: BANK, countryLabel: 'Netherlands'});

  await expect(addDataPage(page).heading(`${BANK} connected`)).toBeFocused();
  await addDataPage(page).root.getByRole('button', {name: 'Back to Accounts'}).click();
  await expect(page).toHaveURL(/\/accounts$/);
  expect(popupOpened).toBe(false);
});

async function bankWithLogo(page: Page, width: number, theme: 'light' | 'dark') {
  await page.setViewportSize({width, height: 900});
  await page.emulateMedia({reducedMotion: 'reduce'});
  await storeTheme(page, theme);
  const metadataUrl = '/bank-connections/aspsps/logos/NL/example';
  await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [
    {name: BANK, country: 'NL', logo: {metadataUrl}},
  ]);
  await mockApi<BankLogo>(page, '**/bank-connections/aspsps/logos/**', {
    url: '/example-neutral.svg',
  });
  await bankProvider(page, '**/example-neutral.svg', (route) =>
    route.fulfill({
      status: 200,
      contentType: 'image/svg+xml',
      body: '<svg xmlns="http://www.w3.org/2000/svg" width="160" height="40"><rect width="160" height="40" fill="#000000"/></svg>',
    }),
  );
}

for (const {width, theme} of [
  {width: 1440, theme: 'light'},
  {width: 390, theme: 'dark'},
  {width: 320, theme: 'light'},
] as const) {
  test(`connects a bank through its consent pages and lists its account under the bank's framed logo at ${width}px in ${theme}`, async ({
    page,
    baseURL,
    bankData,
  }) => {
    await bankWithLogo(page, width, theme);
    let authorizationRequest: unknown;
    let callbackRequest: URL | undefined;
    await mockBankRefresh(page);
    await bankProvider(page, `${API_URL}/bank-connections/authorize`, async (route) => {
      authorizationRequest = route.request().postDataJSON();
      await fulfillJson<BankConnectionAuthorizationResponse>(
        route,
        {authorizationUrl: `${PROVIDER}/consent`},
        201,
      );
    });
    await bankProvider(page, `${PROVIDER}/consent`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<!doctype html><html><body><h1>Enable Banking</h1>
<a href="${PROVIDER}/accounts">Continue with authentication</a></body></html>`,
      }),
    );
    await bankProvider(page, `${PROVIDER}/accounts`, (route) => {
      const callback = new URL('/bank-connections/callback', baseURL);
      callback.searchParams.set('state', 'example-authorization-state');
      callback.searchParams.set('code', 'example-provider-code');
      return route.fulfill({
        status: 200,
        contentType: 'text/html',
        body: `<!doctype html><html><body><h1>Please select the account</h1>
<label><input type="checkbox" name="account" /> Example Checking</label>
<a href="${callback}">Authorize</a></body></html>`,
      });
    });
    // Enable Banking: the callback exchanges the code for the consent the bank gave.
    await bankProvider(page, '**/bank-connections/callback**', async (route) => {
      callbackRequest = new URL(route.request().url());
      await bankData(bank({syncedAt: null}));
      await fulfillRedirect(route, new URL('/accounts?result=connected', baseURL).toString());
    });

    await page.goto('/accounts');
    await expectTheme(page, theme);
    await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
    await connectThroughPicker(page, {name: BANK, countryLabel: 'Netherlands'});
    await expect.poll(() => authorizationRequest).toEqual({aspspName: BANK, aspspCountry: 'NL'});
    await expect(page).toHaveURL(`${PROVIDER}/consent`);
    await page.getByRole('link', {name: 'Continue with authentication'}).click();
    await expect(page.getByRole('heading', {name: 'Please select the account'})).toBeVisible();
    await page.getByRole('checkbox', {name: 'Example Checking'}).check();
    await page.getByRole('link', {name: 'Authorize', exact: true}).click();

    await expect(addDataPage(page).heading('Reading your accounts')).toBeFocused();
    await addDataPage(page).root.getByRole('button', {name: 'Back to Accounts'}).click();
    await expect(page).toHaveURL(/\/accounts$/);
    expect(callbackRequest?.searchParams.get('code')).toBe('example-provider-code');
    expect(callbackRequest?.searchParams.get('state')).toBe('example-authorization-state');

    const accounts = accountsPage(page);
    const row = accounts.account('Example Checking');
    await expect(row).toContainText('Current account · ••1234');
    const plate = row.getByTestId('account-bank-logo');
    await expectLogoPlate(plate);
    const image = plate.locator('img:visible');
    await expect(image).toHaveAttribute('src', /example-neutral\.svg$/);
    await expect(image).toHaveJSProperty('naturalWidth', 160);
    await expect(accounts.accounts).toHaveCount(2);
    await expectNoHorizontalOverflow(page);
  });

  test(`refreshes a bank on the return from connecting it, and holds its removal until the refresh ends at ${width}px in ${theme}`, async ({
    page,
    bankData,
  }) => {
    await bankWithLogo(page, width, theme);
    let refreshRequests = 0;
    let releaseRefresh!: () => void;
    const refreshHeld = new Promise<void>((resolve) => (releaseRefresh = resolve));
    const connections = await watchConnections(page);
    await bankSync(page, '**/bank-connections/*/refresh', async (route) => {
      refreshRequests++;
      await refreshHeld;
      connections.change = (connection: BankConnection) => ({
        bankAccounts: connection.bankAccounts.map((account) => ({
          ...account,
          currentBalanceAmount: '1000.00',
        })),
      });
      await fulfillJson<BankSyncRun>(route, REFRESH_RESULT);
    });
    await bankData(bank({syncedAt: null}));
    await page.goto('/accounts?result=connected');
    await addDataPage(page).root.getByRole('button', {name: 'Go to Home'}).click();
    await page.getByRole('link', {name: /^(Accounts|\d+ accounts)/}).click();
    const accounts = accountsPage(page);
    const row = accounts.account('Example Checking');
    await row.click();
    await expect(accounts.property('Access until')).toContainText('1 Jan 2030');
    await accounts.removeBank(BANK).click();
    await chooseDeleteEverything(accounts.removal);
    try {
      await expect.poll(() => refreshRequests).toBe(1);
      await expect(accounts.removal.getByRole('status')).toHaveText(SYNC_IN_PROGRESS_REMOVAL);
      await expect(accounts.confirmRemoval).toBeDisabled();
    } finally {
      releaseRefresh();
    }
    await expect(accounts.confirmRemoval).toBeEnabled();
    await expectNoHorizontalOverflow(page);
    await page.keyboard.press('Escape');
    await expect(accounts.removal).toBeHidden();
    await expect(accounts.panelBalance).toHaveText('€1,000.00');
    await expect(accounts.property('Type')).toHaveText('Current account');
    await expectNoHorizontalOverflow(page);
    expect(refreshRequests).toBe(1);
  });

  test(`removes a bank from an account's panel, which leaves Accounts empty at ${width}px in ${theme}`, async ({
    page,
    bankData,
  }) => {
    await bankWithLogo(page, width, theme);
    await mockBankRefresh(page);
    const {connectionId, bankAccounts} = await bankData(bank());
    await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
    const accounts = accountsPage(page);
    await accounts.removeBank(BANK).click();
    await chooseDeleteEverything(accounts.removal);
    await accounts.confirmRemoval.click();

    await expect(page.getByText('Bank connection deleted', {exact: true})).toBeVisible();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
    const left = (await (
      await page.request.get(`${API_URL}/bank-connections`)
    ).json()) as BankConnection[];
    expect(left.map(({id}) => id)).not.toContain(connectionId);
  });
}

test.describe('an account without bank sync', () => {
  test.beforeEach(async ({page}) => {
    await withoutBankSync(page);
  });

  test("says in Add data that bank sync isn't available at 320px with nothing moving once importing is known to be on, ignores a bank's return, and asks nothing of banks", async ({
    page,
    freshAccount: _account,
  }) => {
    const bankRequests = trackBankRequests(page);
    await page.setViewportSize({width: 320, height: 700});
    const release = await holdRequests(page, `${API_URL}/bank-imports`);

    const addData = addDataPage(page);
    const importFile = addData.root.getByRole('button', {name: 'Add a statement'});
    try {
      await page.goto('/accounts');
      await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
      await expect(page.getByRole('button', {name: 'Connect a bank'})).toHaveCount(1);
      await expectNoHorizontalOverflow(page);
      await page.getByRole('button', {name: 'Add data'}).first().click();
      await addData.connect.click();
      await expect(addData.noBankSync).toBeVisible();
      await animationsSettled(addData.root);
      await expect(importFile).toHaveCount(0);
      const before = await boxOf(addData.noBankSync);
      release();
      await expect(importFile).toBeVisible();
      await expect(addData.root).toContainText('You can add statements until then.');
      expect(layoutShifts(before, await boxOf(addData.noBankSync))).toEqual([]);
      await expectNoHorizontalOverflow(page);
    } finally {
      release();
    }

    await page.goto('/accounts?result=error');
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
    await expect(addData.root).toHaveCount(0);
    expect(bankRequests).toEqual([]);
  });

  test('shows a bank left from before as plain accounts, with no access, sync or reconnect state, at 320px', async ({
    page,
    bankData,
  }) => {
    await bankData(
      bank({
        status: 'EXPIRED',
        syncStatus: 'EXPIRED',
        syncedAt: '2025-05-01T10:00:00.000Z',
        accounts: [checking],
      }),
    );
    const bankRequests = trackBankRequests(page);
    await page.setViewportSize({width: 320, height: 700});
    await page.goto('/accounts');
    const accounts = accountsPage(page);
    const row = accounts.account('Example Checking');
    await expect(row).toContainText('Current account · ••1234');
    await expect(row).toContainText('€1,234.56');
    await expect(accounts.bank(BANK).getByText('Up to 1 May 2025')).toBeVisible();
    await expect(accounts.attention).toHaveCount(0);
    await expect(page.getByRole('button', {name: /Reconnect/})).toHaveCount(0);
    await expect(page.getByText(/sync|Access/i)).toHaveCount(0);
    await expect(page.getByRole('link', {name: /attention|reconnecting/})).toHaveCount(0);
    await expectNoHorizontalOverflow(page);

    await row.click();
    await expect(accounts.property('Bank')).toContainText(BANK);
    await expect(accounts.property('Status')).toContainText('Up to 1 May 2025');
    await expect(accounts.panel).not.toContainText(/sync|Access|Updated/i);
    await expect(accounts.removeBank(BANK)).toBeVisible();
    await expect(page.getByRole('button', {name: /Reconnect/})).toHaveCount(0);
    await expect(page.getByText(/sync/i)).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    expect(bankRequests).toEqual([]);
  });

  for (const {why, answer} of [
    {why: 'fails to load', answer: (route: Route) => fulfillError(route, 429)},
    {
      why: 'waits for a connection',
      answer: async (route: Route) => {
        await route.request().frame().page().context().setOffline(true);
        await route.abort('internetdisconnected');
      },
    },
  ])
    test(`when how far an account runs ${why}, its page and its bank say nothing about it`, async ({
      page,
      bankData,
    }) => {
      const {bankAccounts} = await bankData(
        bank({
          accounts: [{...checking, transactions: [{amount: '-5.00', bookingDate: '2026-10-01'}]}],
        }),
      );
      const release = await holdRequests(page, '**/bank-connections/coverage?**', {then: answer});
      const accounts = accountsPage(page);
      try {
        await page.goto(`/accounts?accountId=${bankAccounts[0].id}`);
        await expect(accounts.property('Bank')).toContainText(BANK);
        await expect(accounts.property('Status')).toHaveText('');
        await animationsSettled(accounts.panel);
        const place = await boxOf(accounts.property('Type'));
        release();
        await expect(accounts.property('Status')).toHaveText('—');
        await expect(page.getByText(/No transactions yet|Up to/)).toHaveCount(0);
        expect(await boxOf(accounts.property('Type'))).toEqual(place);
      } finally {
        release();
      }
    });
});
