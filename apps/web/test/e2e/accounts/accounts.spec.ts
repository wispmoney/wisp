import type {Locator, Page} from '@playwright/test';
import type {
  BankAccountJoinCandidate,
  BankBalanceTrend,
  BankConnection,
  UpdateBankAccountRequest,
} from '@wisp/contracts';
import {addDays, addMonths, format, parseISO} from 'date-fns';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {SEEDED_TRANSACTION_YEAR_NOW} from '../../constants/seed.constants';
import {createAccount} from '../../data/account.data';
import {MOCK_CONNECTION, REFRESH_RESULT, TARGET_ASPSP} from '../../data/bank-connection.data';
import {bankImport, importedFiles} from '../../data/bank-import.data';
import {createBankTransaction} from '../../data/bank-transaction.data';
import {API_URL, expect, test} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {balanceTrend, mockAccountsApi} from '../../utils/accounts';
import {
  fulfillJson,
  fulfillRedirect,
  mockBankConnections,
  mockBankRefresh,
  mockJson,
  routeBankConnectionsApi,
  transformBankConnections,
} from '../../utils/api-mocks';
import {
  accountRow,
  attentionLines,
  chooseDeleteEverything,
  openAccount,
  openRemoval,
  panelRow,
  routeMockedBankApp,
} from '../../utils/bank-connections';
import {connectThroughPicker} from '../../utils/bank-picker';
import {
  animationsSettled,
  boxOf,
  expectNoHorizontalOverflow,
  expectOnCard,
  expectTheme,
  layoutShifts,
  pageScroller,
  storeTheme,
  wheelPage,
} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';

const MOCK_PROVIDER_ORIGIN = 'https://enablebanking.test';
const PROVIDER_LOGO_URL = 'https://enablebanking.com/brands/NL/ABN-AMRO/';
const MONOCHROME_LOGO_SVG =
  '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 160 40"><rect x="8" y="8" width="144" height="24" fill="#000"/></svg>';
// A 1x1 PNG served in place of the provider logo, so the test does not depend on the live CDN.
const PROVIDER_LOGO_PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNkYPhfDwAChwGA60e6kgAAAABJRU5ErkJggg==',
  'base64',
);
const SYNC_IN_PROGRESS_REMOVAL =
  'Bank sync is in progress. Wait for it to finish before removing this connection.';
const CHECKING = MOCK_CONNECTION.bankAccounts[0];

test.describe('accounts', () => {
  test.use({storageState: VERIFIED_USER_AUTH_FILE});

  test('polls while an automatic synchronization is queued', async ({page}) => {
    let requestCount = 0;
    await mockBankConnections(page, () => {
      requestCount += 1;
      const connection =
        requestCount === 1
          ? {
              ...MOCK_CONNECTION,
              syncStatus: 'QUEUED' as const,
              nextSyncAt: new Date(Date.now() + 60_000).toISOString(),
            }
          : MOCK_CONNECTION;
      return [connection];
    });

    await page.goto('/accounts');
    await expect(page.getByTestId('accounts-total')).toContainText('1,335.00');
    await expect(attentionLines(page)).toHaveCount(0);
    await expect.poll(() => requestCount, {timeout: 12_000}).toBeGreaterThan(1);
    await expect(attentionLines(page)).toHaveCount(0);
  });

  test('lists seeded accounts by bank with the total and how current each is, and opens an account in the panel', async ({
    page,
  }) => {
    await page.clock.setFixedTime(SEEDED_TRANSACTION_YEAR_NOW);
    await mockJson(page, '**/bank-connections/aspsps', [
      {name: 'ABN AMRO', country: 'NL', logoUrl: PROVIDER_LOGO_URL},
    ]);
    await mockJson(page, '**/bank-connections/aspsps/logos/NL/QUJOIEFNUk8', {
      url: PROVIDER_LOGO_URL,
    });
    await page.route(`${PROVIDER_LOGO_URL}*`, (route) =>
      route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        headers: {'Access-Control-Allow-Origin': '*'},
        body: MONOCHROME_LOGO_SVG,
      }),
    );

    let accountId = '';
    await transformBankConnections(page, (connections) => {
      const seededConnection = connections.find(
        (connection) => connection.aspspName === 'ABN AMRO',
      );
      if (!seededConnection) throw new Error('Expected a seeded ABN AMRO connection');
      accountId = seededConnection.bankAccounts[0].id;
      return [seededConnection];
    });

    await page.goto('/accounts?result=connected');

    await expect(page.getByRole('heading', {name: 'Accounts', level: 1})).toBeVisible();
    // The toast times out, so check it on landing rather than after the later steps.
    await expect(page.getByText('Bank connection added')).toBeVisible();
    await expect(page).toHaveURL(new RegExp('/accounts$'));
    await expect(page.getByTestId('accounts-total')).toContainText('€123.45');
    const bank = page.getByRole('region', {name: 'ABN AMRO'});
    const row = accountRow(page, accountId);
    await expect(bank.getByTestId(`account-row-${accountId}`)).toBeVisible();
    await expect(row).toContainText('Daily spending');
    await expect(row).toContainText('Current account');
    await expect(row).toContainText('€123.45');
    // The seeded bank last synced on 26 Aug, more than a day before the fixed clock.
    const freshness = bank.getByTestId('account-freshness');
    await expect(freshness).toHaveText('Synced 35 days ago');
    await expect(freshness).toHaveAttribute('data-tone', 'warning');

    const bankLogo = bank.getByTestId('account-bank-logo');
    await page.evaluate(() => document.documentElement.classList.remove('dark'));
    await expect(bankLogo.locator('img:visible')).toHaveAttribute('src', PROVIDER_LOGO_URL);
    await expect(bankLogo).toHaveCSS('width', '28px');
    await expect(bankLogo).toHaveCSS('height', '28px');
    for (const theme of ['light', 'dark']) {
      await page.evaluate(
        (value) => document.documentElement.classList.toggle('dark', value === 'dark'),
        theme,
      );
      await expect(bankLogo.locator('img')).toHaveAttribute('src', PROVIDER_LOGO_URL);
      await expect(bankLogo).toHaveCSS(
        'background-color',
        theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(239, 239, 241)',
      );
      await expect(bankLogo).toHaveCSS('border-top-width', '1px');
      await expect(bankLogo).toHaveCSS('border-top-color', 'rgb(212, 212, 217)');
    }

    await page.setViewportSize({width: 1100, height: 400});
    await expect(row).not.toBeInViewport();
    await pageScroller(page).evaluate((element) => element.scrollTo(0, element.scrollHeight));
    await expect(row).toBeInViewport();
    const rowTop = (await boxOf(row)).y;
    const panel = await openAccount(page, accountId);
    await animationsSettled(row);
    expect((await boxOf(row)).y).toBeCloseTo(rowTop, 0);
    await expect(panel.getByRole('heading', {name: 'Daily spending'})).toBeVisible();
    await expect(panel.getByTestId('account-balance')).toContainText('€123.45');
    for (const [label, value] of [
      ['Status', 'Synced 35 days ago'],
      ['Access until', '1 Jan 2030'],
      ['Bank', 'ABN AMRO'],
    ]) {
      await expect(panelRow(panel, label)).toContainText(value);
    }
    await expect(panel.getByRole('button', {name: 'Remove ABN AMRO'})).toBeVisible();
    const transactions = panel.getByRole('region', {name: 'Transactions'});
    await expect(transactions.getByRole('listitem').first()).toBeVisible();

    const scroller = pageScroller(page);
    await wheelPage(row, (await boxOf(row)).y - page.viewportSize()!.height + 1);
    const closedAt = await scroller.evaluate((element) => element.scrollTop);
    expect(closedAt).toBeGreaterThan(0);
    await expect(row).not.toBeInViewport();
    await panel.getByRole('button', {name: 'Close account'}).click();
    await expect(panel).toBeHidden();
    await expect(row).toBeFocused();
    await animationsSettled(row);
    expect(await scroller.evaluate((element) => element.scrollTop)).toBe(closedAt);
    await openAccount(page, accountId);
    await transactions.getByRole('link', {name: 'All'}).click();
    await expect(page).toHaveURL(/\/transactions\?/);
    expect(new URL(page.url()).searchParams.get('bankAccountIds')).toBe(
      JSON.stringify([accountId]),
    );
    await expect(
      page
        .getByTestId(/^bank-transaction-row-/)
        .filter({hasText: 'Provider purchase'})
        .first(),
    ).toBeVisible();
  });

  for (const {syncStatus, label, detail, reconnect} of [
    {
      syncStatus: 'FAILED',
      label: 'Sync failed',
      detail: 'no updates since 1 Jan 2020 · retries on its own',
      reconnect: false,
    },
    {
      syncStatus: 'PARTIAL',
      label: 'Automatic sync is partial',
      detail: 'no updates since 1 Jan 2020 · retries on its own',
      reconnect: false,
    },
    {
      syncStatus: 'RATE_LIMITED',
      label: 'Automatic sync is rate-limited',
      detail: 'no updates since 1 Jan 2020 · retries on its own',
      reconnect: false,
    },
    {
      syncStatus: 'EXPIRED',
      label: 'Access expired',
      detail: 'no updates since 1 Jan 2020',
      reconnect: true,
    },
  ] as const) {
    test(`shows the ${syncStatus} sync problem with the bank's last successful sync`, async ({
      page,
    }) => {
      await mockBankConnections(page, [
        {
          ...MOCK_CONNECTION,
          syncStatus,
          // A partial run moves the last sync on without making the bank up to date.
          lastSyncedAt: new Date(Date.now() - 60_000).toISOString(),
          lastSuccessfulSyncAt: '2020-01-01T12:00:00.000Z',
          createdAt: '2026-01-01T00:00:00.000Z',
          nextSyncAt: '2020-01-02T00:00:00.000Z',
          lastSyncError: 'Synthetic bank refresh failed.',
        },
      ]);

      await page.goto('/accounts');
      const problems = attentionLines(page);
      await expect(problems).toHaveCount(1);
      await expect(problems).toContainText(`${label} · ${detail}`);
      await expect(problems.getByRole('button', {name: 'Reconnect'})).toHaveCount(
        reconnect ? 1 : 0,
      );
      await expect(page.getByTestId('accounts-attention-count')).toHaveText(
        '1 bank needs attention',
      );

      const panel = await openAccount(page, CHECKING.id);
      await expect(panel.getByRole('button', {name: 'Reconnect'})).toHaveCount(reconnect ? 1 : 0);
    });
  }

  for (const {syncStatus, since, lastSuccessfulSyncAt, createdAt} of (
    ['FAILED', 'PARTIAL', 'RATE_LIMITED'] as const
  ).flatMap((syncStatus) => [
    {
      syncStatus,
      since: 'the last successful sync',
      lastSuccessfulSyncAt: new Date(Date.now() - 23 * 60 * 60_000).toISOString(),
      createdAt: '2020-01-01T12:00:00.000Z',
    },
    {
      syncStatus,
      since: 'connecting a bank that never fully synced',
      lastSuccessfulSyncAt: null,
      createdAt: new Date(Date.now() - 60 * 60_000).toISOString(),
    },
  ])) {
    test(`keeps a ${syncStatus} sync quiet within a day of ${since}`, async ({page}) => {
      await mockBankConnections(page, [
        {
          ...MOCK_CONNECTION,
          syncStatus,
          lastSyncedAt: new Date(Date.now() - 60_000).toISOString(),
          lastSuccessfulSyncAt,
          createdAt,
          nextSyncAt: new Date(Date.now() + 15 * 60_000).toISOString(),
          lastSyncError: 'Synthetic bank refresh failed.',
        },
      ]);

      await page.goto('/accounts');
      await expect(page.getByTestId('accounts-total')).toContainText('1,335.00');
      await expect(attentionLines(page)).toHaveCount(0);
      await expect(
        page
          .getByRole('navigation', {name: 'Primary'})
          .getByRole('link', {name: 'Accounts', exact: true}),
      ).toBeVisible();
    });
  }

  for (const syncStatus of ['QUEUED', 'RUNNING'] as const) {
    test(`keeps ${syncStatus} automatic sync silent while polling`, async ({page}) => {
      let requestCount = 0;
      await mockBankConnections(page, () => {
        requestCount += 1;
        return [
          {
            ...MOCK_CONNECTION,
            syncStatus,
            lastSyncedAt: '2020-01-01T00:00:00.000Z',
            lastSuccessfulSyncAt: new Date(Date.now() - 60 * 60_000).toISOString(),
            nextSyncAt: '2020-01-02T00:00:00.000Z',
          },
        ];
      });

      await page.goto('/accounts');
      await expect(page.getByTestId('accounts-total')).toContainText('1,335.00');
      await expect(attentionLines(page)).toHaveCount(0);
      await expect.poll(() => requestCount, {timeout: 12_000}).toBeGreaterThan(1);
      await expect(attentionLines(page)).toHaveCount(0);
    });
  }

  test('asks to reconnect when consent is missing', async ({page}) => {
    await mockBankConnections(page, [{...MOCK_CONNECTION, consentValidUntil: null}]);

    await page.goto('/accounts');
    await expect(attentionLines(page)).toContainText('Access expired');
    const panel = await openAccount(page, CHECKING.id);
    await expect(panel.getByRole('button', {name: 'Reconnect'})).toBeVisible();
  });

  test('asks to reconnect when persisted consent has expired', async ({page}) => {
    await transformBankConnections(page, (connections) =>
      connections.map((connection) => ({
        ...connection,
        status: 'AUTHORIZED',
        consentValidUntil: '2020-01-01T00:00:00.000Z',
        syncStatus: 'SUCCEEDED',
        nextSyncAt: '2030-01-01T00:00:00.000Z',
      })),
    );

    await page.goto('/accounts');

    const expired = page
      .getByRole('region')
      .filter({has: attentionLines(page).filter({hasText: 'Access expired'})})
      .first()
      .getByTestId(/^account-row-/)
      .first();
    await expect(expired).toBeVisible();
    await expired.click();
    await expect(
      page.getByTestId('account-panel').getByRole('button', {name: 'Reconnect'}),
    ).toBeVisible();
  });

  test('requires explicit confirmation before removing a connected bank connection', async ({
    page,
  }) => {
    await page.setViewportSize({width: 393, height: 852});
    const connectedConnectionId = '00000000-0000-4000-8000-000000000097';
    let connectedConnectionVisible = true;
    let deleteCalled = false;
    let accountId = '';

    await transformBankConnections(page, (connections) => {
      const connectedConnection = {
        ...connections[0],
        id: connectedConnectionId,
        status: 'AUTHORIZED',
        lastSyncedAt: null,
      };
      accountId = connectedConnection.bankAccounts[0].id;
      return connectedConnectionVisible ? [connectedConnection] : [];
    });
    await page.route(`**/bank-connections/${connectedConnectionId}`, async (route) => {
      if (route.request().method() !== 'DELETE') {
        await route.continue();
        return;
      }

      deleteCalled = true;
      connectedConnectionVisible = false;
      expect(route.request().postDataJSON()).toEqual({confirmation: 'DELETE'});
      await route.fulfill({status: 204, body: ''});
    });

    await page.goto('/accounts');
    await expect(page.getByTestId(/^account-row-/).first()).toBeVisible();

    await page.emulateMedia({reducedMotion: 'reduce'});
    const dialog = await openRemoval(page, accountId);
    await chooseDeleteEverything(dialog);
    await dialog.getByRole('button', {name: 'Cancel'}).click();
    await expect(dialog).toHaveCount(0);
    await page.getByTestId('account-panel').getByRole('button', {name: 'Remove ABN AMRO'}).click();
    await expect(dialog.getByRole('heading', {name: 'Remove ABN AMRO?'})).toBeVisible();
    await expect(dialog.getByRole('radio', {name: /^Keep accounts and history/})).toBeChecked();
    expect(deleteCalled).toBe(false);

    const confirmButton = page.getByTestId(`remove-bank-confirm-${connectedConnectionId}`);
    await expect(confirmButton).toHaveText('Remove connection');
    await chooseDeleteEverything(dialog);
    await expect(
      dialog.getByText(
        "Permanently deletes the account and its transactions. This can't be undone.",
      ),
    ).toBeVisible();
    await expect(confirmButton).toHaveText('Delete permanently');
    await expect(confirmButton).toBeEnabled();
    await confirmButton.click();

    await expect(page.getByText('Bank connection removed', {exact: true})).toBeVisible();
    expect(deleteCalled).toBe(true);
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(page.getByTestId('account-panel')).toHaveCount(0);
    await expect(page.getByTestId(/^account-row-/)).toHaveCount(0);
  });

  test('returns to the installed app after bank authorization', async ({page, context}) => {
    // Before opening the page: the list loads the supported banks for its logos, and the picker reuses that answer.
    await mockJson(page, '**/bank-connections/aspsps', [
      {
        name: 'Mock ASPSP',
        country: 'NL',
        logoUrl: 'https://enablebanking.com/brands/NL/Mock-ASPSP/',
      },
    ]);
    await page.goto('/accounts');
    const authorizationUrl = 'https://bank.example.test/mock-bank-authorization';
    const callbackUrl = new URL('./accounts?result=connected', page.url()).toString();
    await mockJson(page, '**/bank-connections/authorize', {authorizationUrl}, 201);
    await context.route('**/mock-bank-authorization', async (route) => {
      await fulfillRedirect(route, callbackUrl);
    });

    let popupOpened = false;
    page.on('popup', () => {
      popupOpened = true;
    });

    await connectThroughPicker(page, {name: 'Mock ASPSP', countryLabel: 'Netherlands'});

    await expect(page.getByText('Bank connection added')).toBeVisible();
    await expect(page).toHaveURL(/\/accounts$/);
    expect(popupOpened).toBe(false);
  });

  test('keeps the account list usable at phone widths', async ({page}) => {
    await mockBankRefresh(page);
    await page.setViewportSize({width: 393, height: 852});
    await page.goto('/accounts');

    const heading = page.getByRole('heading', {name: 'Accounts', level: 1});
    const group = page.getByRole('region', {name: 'ABN AMRO'});
    const row = group.getByTestId(/^account-row-/).first();

    await expect(heading).toBeVisible();
    await expect(row).toBeVisible();
    // Adding data lives in the navigation's Add data; the page's header has no add buttons.
    await expect(
      page.getByTestId('accounts-page').getByRole('button', {name: 'Connect a bank'}),
    ).toHaveCount(0);
    const [headingBox, groupBox, rowBox] = await Promise.all([
      boxOf(heading),
      boxOf(group),
      boxOf(row),
    ]);
    expect(headingBox.height).toBe(26);
    // The rows run to the page's edges, their content inset to its margin.
    expect(groupBox.x).toBe(0);
    expect(groupBox.x + groupBox.width).toBe(393);
    expect(rowBox.height).toBeGreaterThanOrEqual(60);
    await expectNoHorizontalOverflow(page);
  });

  test('keeps the account list within a narrow phone viewport', async ({page}) => {
    await page.setViewportSize({width: 320, height: 852});
    await page.goto('/accounts');

    const group = page.getByRole('region', {name: 'ABN AMRO'});
    const activeTab = page.getByTestId('app-tab-bar').getByRole('link', {name: 'Accounts'});

    await expect(group.getByRole('button', {name: /Daily spending/})).toBeVisible();
    await expect(activeTab).toHaveAttribute('aria-current', 'page');

    const [groupBox, activeTabBox] = await Promise.all([boxOf(group), boxOf(activeTab)]);
    expect(groupBox.x + groupBox.width).toBeLessThanOrEqual(320);
    expect(activeTabBox.height).toBeGreaterThanOrEqual(44);
    await expectNoHorizontalOverflow(page);
  });

  test('supports enlarged text without horizontal overflow', async ({page}) => {
    await page.setViewportSize({width: 320, height: 852});
    await page.goto('/accounts');
    await page.evaluate(() => {
      document.documentElement.style.fontSize = '200%';
    });

    await expect(page.getByTestId(/^account-row-/).first()).toBeVisible();
    await expectNoHorizontalOverflow(page);
  });
});

test.describe('mocked Enable Banking bank connection', () => {
  test.use({storageState: {cookies: [], origins: []}, serviceWorkers: 'block'});

  test.beforeEach(async ({page, baseURL}) => {
    await routeMockedBankApp(page, baseURL);
  });

  test('totals known balances in their one currency, or else the base currency, without phone overflow', async ({
    page,
  }) => {
    test.setTimeout(20_000);
    const multiCurrencyConnection: BankConnection = {
      ...MOCK_CONNECTION,
      bankAccounts: [
        ...MOCK_CONNECTION.bankAccounts,
        {
          ...CHECKING,
          id: '00000000-0000-4000-8000-000000000099',
          details: 'Mock USD account',
          currency: 'USD',
          currentBalanceAmount: '50.00',
          currentBalanceInBaseCurrency: '46.00',
          maskedIdentifier: '****9012',
        },
      ],
    };
    const balances = (amount: string | null): BankConnection => ({
      ...MOCK_CONNECTION,
      bankAccounts: MOCK_CONNECTION.bankAccounts.map((account) => ({
        ...account,
        currentBalanceAmount: amount,
        latestBalances: [],
      })),
    });
    const currencies = (
      baseCurrency: string | null,
      [first, second]: [string, string],
    ): BankConnection => ({
      ...MOCK_CONNECTION,
      baseCurrency,
      bankAccounts: [
        {...MOCK_CONNECTION.bankAccounts[0], currency: first},
        {...MOCK_CONNECTION.bankAccounts[1], currency: second},
      ],
    });
    let connection = currencies(null, ['EUR', 'EUR']);
    await page.setViewportSize({width: 320, height: 852});
    await mockBankConnections(page, () => [connection]);
    const total = page.getByTestId('accounts-total').locator('.numeric').first();
    const rows = page.getByTestId(/^account-row-/);

    // Balances in one currency add up in that currency, before the owner has a base currency.
    await page.goto('/accounts');
    await expect(total).toHaveText('€1,335.00');
    connection = currencies('EUR', ['USD', 'USD']);
    await page.reload();
    await expect(total).toHaveText('$1,335.00');
    // Mixed currencies add up only in the base currency.
    connection = currencies(null, ['EUR', 'USD']);
    await page.reload();
    await expect(rows).toHaveCount(2);
    await expect(total).toHaveCount(0);

    connection = balances('0.00');
    await page.reload();
    // The total, the bank's subtotal and both rows.
    await expect(page.getByText('€0.00', {exact: true})).toHaveCount(4);
    connection.bankAccounts[0].currentBalanceAmount = '-25.00';
    connection.bankAccounts[1].currentBalanceAmount = '25.00';
    await page.reload();
    await expect(rows.first()).toContainText('-€25.00');
    await expect(total).toHaveText('€0.00');
    connection = balances(null);
    await page.reload();
    await expect(rows).toHaveCount(2);
    await expect(total).toHaveCount(0);

    connection = multiCurrencyConnection;
    await page.reload();
    const usdRow = accountRow(page, '00000000-0000-4000-8000-000000000099');
    await expect(usdRow).toContainText('$50.00');
    await expect(usdRow).toContainText('≈ €46.00');
    await expect(total).toHaveText('€1,381.00');
    for (const amount of ['0', '0.00', '-0.00']) {
      connection.bankAccounts[2].currentBalanceAmount = amount;
      connection.bankAccounts[2].currentBalanceInBaseCurrency = '0.00';
      await page.reload();
      await expect(usdRow).toContainText('$0.00');
      await expect(usdRow.getByText(/≈/)).toHaveCount(0);
      await expect(total).toHaveText('€1,335.00');
    }
    // Zero balances need no exchange rate and do not change the total's currency.
    connection.bankAccounts[2].currentBalanceInBaseCurrency = null;
    await page.reload();
    await expect(total).toHaveText('€1,335.00');
    connection.bankAccounts[2].currentBalanceAmount = '-50.00';
    connection.bankAccounts[2].currentBalanceInBaseCurrency = '-46.00';
    await page.reload();
    await expect(usdRow).toContainText('≈ -€46.00');
    await expect(total).toHaveText('€1,289.00');
    connection.bankAccounts[2].currentBalanceAmount = '0.01';
    connection.bankAccounts[2].currentBalanceInBaseCurrency = '0.00';
    await page.reload();
    await expect(usdRow).toContainText('≈ €0.00');
    const [cardBox, totalBox] = await Promise.all([
      boxOf(page.getByTestId('accounts-total')),
      boxOf(total),
    ]);
    expect(totalBox.x + totalBox.width).toBeLessThanOrEqual(cardBox.x + cardBox.width);
    await expectNoHorizontalOverflow(page);
  });

  test('reconnects an expired bank from its problem line after a failed start, and from its panel', async ({
    page,
  }) => {
    const expired = {...MOCK_CONNECTION, status: 'EXPIRED' as const};
    let reconnected = false;
    let startFails = true;
    const authorizations: unknown[] = [];
    await mockAccountsApi(page, () => ({connections: [reconnected ? MOCK_CONNECTION : expired]}));
    await page.route('**/bank-connections/authorize', async (route) => {
      if (startFails) {
        startFails = false;
        return fulfillJson(route, {message: 'Internal server error'}, 500);
      }
      authorizations.push(route.request().postDataJSON());
      await fulfillJson(route, {authorizationUrl: `${MOCK_PROVIDER_ORIGIN}/consent`}, 201);
    });
    // The bank sends the owner straight back, as Enable Banking's callback does once it has the consent.
    await page.route(`${MOCK_PROVIDER_ORIGIN}/consent`, async (route) => {
      reconnected = true;
      await fulfillRedirect(route, new URL('/accounts?result=connected', page.url()).toString());
    });
    await page.goto('/accounts');

    const problem = attentionLines(page);
    await expect(problem).toContainText('Access expired');
    await problem.getByRole('button', {name: 'Reconnect'}).click();
    const startFailed = page
      .locator('[data-sonner-toast]')
      .filter({hasText: "Couldn't add the bank connection"});
    await expect(startFailed).toHaveText("Couldn't add the bank connectionTry again in a moment.");
    expect(await countAfterToasts(page, startFailed)).toBe(1);

    const panel = await openAccount(page, CHECKING.id);
    await panel.getByRole('button', {name: 'Reconnect'}).click();
    await expect(page.getByText('Bank connection added')).toBeVisible();
    await expect(page).toHaveURL(/\/accounts$/);
    expect(authorizations).toEqual([
      {aspspName: TARGET_ASPSP.name, aspspCountry: TARGET_ASPSP.country},
    ]);
    await expect(accountRow(page, CHECKING.id)).toBeVisible();
    await expect(attentionLines(page)).toHaveCount(0);
  });

  test('removes a connected bank from its account panel and keeps its accounts and history as imported files', async ({
    page,
  }) => {
    const imported = importedFiles(MOCK_CONNECTION.bankAccounts);
    let removal: unknown = null;
    await mockAccountsApi(page, () => ({connections: removal ? [imported] : [MOCK_CONNECTION]}));
    await page.route(`**/bank-connections/${MOCK_CONNECTION.id}`, async (route) => {
      if (route.request().method() !== 'DELETE') return route.continue();
      removal = route.request().postDataJSON();
      await route.fulfill({status: 204, body: ''});
    });
    await page.goto('/accounts');

    const panel = await openAccount(page, CHECKING.id);
    await expect(panelRow(panel, 'Access until')).toContainText('1 Jan 2030');
    await panel.getByRole('button', {name: 'Remove Mock ASPSP'}).click();
    const dialog = page.getByRole('dialog', {name: 'Remove Mock ASPSP?'});
    await expect(dialog.getByRole('radio', {name: /^Keep accounts and history/})).toBeChecked();
    await expect(
      dialog.getByText(
        'Syncing stops. Your 2 accounts and their transactions stay, and you can add statement files.',
      ),
    ).toBeVisible();
    const confirm = dialog.getByRole('button', {name: 'Remove connection', exact: true});
    await expect(confirm).toBeEnabled();
    await confirm.click();

    await expect(page.getByText('Bank connection removed', {exact: true})).toBeVisible();
    expect(removal).toEqual({keepAccounts: true});
    // The kept account stays open, now imported, under the bank its statements will be checked against.
    await expect(page).toHaveURL(new RegExp(`/accounts\\?accountId=${CHECKING.id}$`));
    await expect(panelRow(panel, 'Status')).toContainText('Imported');
    await expect(panel.getByRole('button', {name: 'Remove account'})).toBeVisible();
    await expect(
      page.getByRole('region', {name: 'Mock ASPSP'}).getByTestId(`account-row-${CHECKING.id}`),
    ).toBeVisible();
  });

  test('removes a bank connection after failed attempts: in the open dialog, rate-limited, and after closing', async ({
    page,
  }) => {
    const connectionId = MOCK_CONNECTION.id;
    let connectionVisible = true;
    const failures = [500, 429, 'held', 'held'];
    const releases: Array<() => void> = [];
    await mockAccountsApi(page, () => ({
      connections: connectionVisible ? [MOCK_CONNECTION] : [],
      imports: [],
    }));
    await page.route(`**/bank-connections/${connectionId}`, async (route) => {
      if (route.request().method() !== 'DELETE') return route.fallback();
      const failure = failures.shift();
      if (failure === 500) return fulfillJson(route, {message: 'Internal server error'}, 500);
      if (failure === 429) return fulfillJson(route, {retryAfterSeconds: 30}, 429);
      if (failure === 'held') {
        await new Promise<void>((resolve) => releases.push(resolve));
        return fulfillJson(route, {message: 'Internal server error'}, 500);
      }

      connectionVisible = false;
      await route.fulfill({status: 204, body: ''});
    });

    await page.goto('/accounts');
    const dialog = await openRemoval(page, CHECKING.id);
    const reopen = async () => {
      await page
        .getByTestId('account-panel')
        .getByRole('button', {name: 'Remove Mock ASPSP'})
        .click();
      await chooseDeleteEverything(dialog);
    };
    await chooseDeleteEverything(dialog);
    const confirm = dialog.getByRole('button', {name: 'Delete permanently'});
    const failed = page.getByText("Couldn't remove the bank connection. Try again in a moment.");
    await confirm.click();

    await expect(dialog.getByRole('alert')).toHaveText(
      "Couldn't remove the bank connection. Try again in a moment.",
    );
    expect(await countAfterToasts(page, failed)).toBe(1);
    expect(await countAfterToasts(page, page.locator('[data-sonner-toast]'))).toBe(0);

    await confirm.click();
    const rateLimited = page.getByText('Too many requests', {exact: true});
    await expect(rateLimited).toBeVisible();
    expect(await countAfterToasts(page, rateLimited)).toBe(1);
    await expect(failed).toHaveCount(0);
    await expect(dialog).toBeVisible();

    try {
      await confirm.click();
      await expect.poll(() => releases.length).toBe(1);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    } finally {
      releases.shift()?.();
    }
    const failedToast = page
      .locator('[data-sonner-toast]')
      .filter({hasText: "Couldn't remove the bank connection"});
    await expect(failedToast).toHaveText(
      "Couldn't remove the bank connectionTry again in a moment.",
    );
    expect(await countAfterToasts(page, failedToast)).toBe(1);

    const secondFailure = page.waitForResponse(
      (response) =>
        response.url().endsWith(`/bank-connections/${connectionId}`) &&
        response.request().method() === 'DELETE',
    );
    try {
      await reopen();
      await confirm.click();
      await expect.poll(() => releases.length).toBe(1);
      await page.keyboard.press('Escape');
      await expect(dialog).toBeHidden();
    } finally {
      releases.shift()?.();
    }
    await secondFailure;
    expect(await countAfterToasts(page, failedToast)).toBe(1);

    await reopen();
    await expect(dialog.getByRole('alert')).toHaveCount(0);
    await confirm.click();
    await expect(page.getByText('Bank connection removed', {exact: true})).toBeVisible();
    await expect(dialog).toBeHidden();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(page.getByTestId(/^account-row-/)).toHaveCount(0);
  });

  test('renames an account in its panel, hides it with the total dropping, and shows it again from Show hidden', async ({
    page,
  }) => {
    const savingsId = MOCK_CONNECTION.bankAccounts[1].id;
    const {connections, updates, failNext, holdNext} = await mockAccountSettings(page, [
      MOCK_CONNECTION,
    ]);
    await mockAccountsApi(page, () => ({connections: connections()}));
    await page.goto('/accounts');
    await expect(page.getByTestId('accounts-total')).toContainText('1,335.00');

    const panel = await openAccount(page, savingsId);
    await expect(panel.getByRole('button', {name: 'Remove account'})).toHaveCount(0);
    const field = panel.getByRole('textbox', {name: 'Name'});
    await expect(field).toHaveValue('Mock ASPSP savings account');
    const pencil = panelRow(panel, 'Name').locator('.lucide-pencil');
    await expect(pencil).toBeVisible();
    // Escape takes back an edit without saving, and leaves the panel open.
    await field.fill('Something else');
    await expect(pencil).toBeHidden();
    await field.press('Escape');
    await expect(field).toHaveValue('Mock ASPSP savings account');
    await expect(panel).toBeVisible();
    await field.fill('  Holiday savings ');
    failNext.add('PATCH');
    await field.press('Enter');
    await expect(page.getByText("Couldn't rename the account. Try again.")).toBeVisible();
    await expect(field).toHaveValue('  Holiday savings ');
    // The save state sits inside the field, so the row around it doesn't move.
    const nameRow = panelRow(panel, 'Name');
    await animationsSettled(panel);
    const before = await nameRow.boundingBox();
    await field.focus();
    const release = holdNext('PATCH');
    try {
      await field.press('Enter');
      await expect(nameRow.getByRole('status')).toHaveText('Saving…');
      await expect(pencil).toHaveCount(0);
    } finally {
      release();
    }
    await expect(nameRow.getByRole('status')).toHaveText('Saved');
    await expect(pencil).toHaveCount(0);
    expect(layoutShifts(before, await nameRow.boundingBox())).toEqual([]);
    await expect(field).toHaveValue('Holiday savings');
    await expect(panel.getByRole('heading', {name: 'Holiday savings'})).toBeVisible();
    await expect(accountRow(page, savingsId)).toContainText('Holiday savings');

    const hideSwitch = panel.getByTestId('account-hidden-switch');
    await expect(hideSwitch).not.toBeChecked();
    await expect(panel.getByRole('switch', {name: 'Hide from lists and totals'})).toBeVisible();
    await hideSwitch.click();
    await expect(hideSwitch).toBeChecked();
    expect(updates).toEqual([
      {alias: 'Holiday savings'},
      {alias: 'Holiday savings'},
      {isHidden: true},
    ]);
    await expect(page.getByTestId('accounts-total')).toContainText('1,234.56');
    await expect(accountRow(page, savingsId)).toHaveCount(0);

    await page.keyboard.press('Escape');
    await expect(panel).toHaveCount(0);
    await page.getByTestId('accounts-show-hidden').click();
    const hiddenRow = accountRow(page, savingsId);
    await expect(hiddenRow).toContainText('Holiday savingsHidden');
    await hiddenRow.click();
    await expect(page).toHaveURL(new RegExp(`/accounts\\?accountId=${savingsId}$`));
    await hideSwitch.click();
    await expect(hideSwitch).not.toBeChecked();
    await expect(hiddenRow).not.toContainText('Hidden');
    await expect(page.getByTestId('accounts-show-hidden')).toHaveCount(0);
    await expect(page.getByTestId('accounts-total')).toContainText('1,335.00');
    expect(updates[updates.length - 1]).toEqual({isHidden: false});
  });

  test('removes an imported-files account after a plain confirmation of what goes, or hides it instead', async ({
    page,
  }) => {
    const fileAccount = {
      ...CHECKING,
      id: '00000000-0000-4000-8000-000000000401',
      details: 'Example Card',
    };
    const files = importedFiles([fileAccount]);
    const {connections, updates, removals, failNext} = await mockAccountSettings(page, [
      MOCK_CONNECTION,
      files,
    ]);
    await mockAccountsApi(page, () => ({
      connections: connections(),
      // One import only it holds, and one shared with the bank's account, which stays.
      imports: [
        bankImport(fileAccount.id),
        bankImport(fileAccount.id, {
          accounts: [
            {
              id: fileAccount.id,
              name: null,
              currency: 'EUR',
              created: false,
              removedWithImport: false,
            },
            {
              id: CHECKING.id,
              name: null,
              currency: 'EUR',
              created: false,
              removedWithImport: false,
            },
          ],
        }),
      ],
      transactions: [1, 2, 3].map((day) =>
        createBankTransaction({
          id: `00000000-0000-4000-8000-00000000071${day}`,
          bookingDate: `2026-11-0${day}`,
          bankAccountId: fileAccount.id,
        }),
      ),
    }));
    await page.goto('/accounts');
    const settings = await openAccount(page, fileAccount.id);
    await settings.getByRole('button', {name: 'Remove account'}).click();
    let dialog = page.getByRole('dialog', {name: 'Remove Example Card?'});
    await expect(dialog.getByTestId('remove-account-summary')).toHaveText(
      'The accountExample CardTransactions3Imports1',
    );
    await expect(dialog).toContainText("This can't be undone.");
    await dialog.getByRole('button', {name: 'Hide it instead'}).click();
    await expect(dialog).toHaveCount(0);
    await expect(settings.getByTestId('account-hidden-switch')).toBeChecked();
    expect(updates).toEqual([{isHidden: true}]);
    expect(removals).toEqual([]);

    await settings.getByRole('button', {name: 'Remove account'}).click();
    dialog = page.getByRole('dialog', {name: 'Remove Example Card?'});
    await expect(dialog.getByRole('button', {name: 'Hide it instead'})).toBeDisabled();
    failNext.add('DELETE');
    await dialog.getByRole('button', {name: 'Remove account'}).click();
    await expect(dialog.getByRole('alert')).toContainText("Couldn't remove Example Card");
    await expect(page).toHaveURL(new RegExp(`/accounts\\?accountId=${fileAccount.id}$`));
    await dialog.getByRole('button', {name: 'Remove account'}).click();

    await expect(page.getByText('Example Card removed with its 3 transactions')).toBeVisible();
    expect(removals).toEqual([
      {
        path: `/bank-connections/${files.id}/accounts/${fileAccount.id}`,
        body: {confirmation: 'DELETE'},
      },
      {
        path: `/bank-connections/${files.id}/accounts/${fileAccount.id}`,
        body: {confirmation: 'DELETE'},
      },
    ]);
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(settings).toHaveCount(0);
    await expect(accountRow(page, fileAccount.id)).toHaveCount(0);
    await expect(accountRow(page, CHECKING.id)).toBeVisible();
  });

  test('explains a synchronization conflict that arrives while the removal dialog is open', async ({
    page,
  }) => {
    let running = false;
    await mockAccountsApi(page, () => ({
      connections: [{...MOCK_CONNECTION, syncStatus: running ? 'RUNNING' : 'SUCCEEDED'}],
    }));
    await page.goto('/accounts');
    await chooseDeleteEverything(await openRemoval(page, CHECKING.id));
    const confirm = page.getByRole('button', {name: 'Delete permanently', exact: true});
    await expect(confirm).toBeEnabled();
    running = true;
    await page.evaluate(() => {
      Object.defineProperty(document, 'visibilityState', {value: 'hidden', configurable: true});
      window.dispatchEvent(new Event('visibilitychange'));
      Object.defineProperty(document, 'visibilityState', {value: 'visible', configurable: true});
      window.dispatchEvent(new Event('visibilitychange'));
    });
    await expect(confirm).toBeDisabled();
    await expect(
      page.getByRole('dialog').getByText(SYNC_IN_PROGRESS_REMOVAL, {exact: true}),
    ).toBeVisible();
  });

  for (const syncStatus of ['QUEUED', 'RUNNING'] as const) {
    test(`blocks removal and explains why while bank sync is ${syncStatus}`, async ({page}) => {
      let removals = 0;
      await mockAccountsApi(page, () => ({connections: [{...MOCK_CONNECTION, syncStatus}]}));
      await page.route(`**/bank-connections/${MOCK_CONNECTION.id}`, (route) => {
        removals++;
        return route.fulfill({status: 204, body: ''});
      });
      await page.goto('/accounts');
      const dialog = await openRemoval(page, CHECKING.id);
      await expect(dialog.getByRole('status')).toHaveText(SYNC_IN_PROGRESS_REMOVAL);
      await chooseDeleteEverything(dialog);
      const confirm = dialog.getByRole('button', {name: 'Delete permanently'});
      await expect(confirm).toBeDisabled();
      await dialog.locator('form').evaluate((form: HTMLFormElement) => form.requestSubmit());
      await expect(dialog).toBeVisible();
      expect(removals).toBe(0);
    });
  }

  test('the total balance line spans the picked range on a fitted scale, and pointing at it shows that balance in the headline until the pointer leaves', async ({
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 900});
    const iso = (date: Date) =>
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
    const now = new Date();
    const historyStart = iso(new Date(now.getFullYear(), now.getMonth() - 20, 1));
    const sent: {interval: string; from: string; periods: {end: string; total: string}[]}[] = [];
    await mockAccountsApi(page, () => ({connections: [MOCK_CONNECTION], imports: []}));
    await page.route(
      (url) => url.origin === API_URL && url.pathname === '/bank-transactions/balance-trend',
      (route) => {
        const url = new URL(route.request().url());
        const interval = url.searchParams.get('interval')!;
        const from = url.searchParams.get('from')!;
        const to = url.searchParams.get('to')!;
        const ends: string[] = [];
        const start = new Date(`${from > historyStart ? from : historyStart}T00:00:00`);
        for (let day = start; iso(day) <= to;) {
          const end = interval === 'day' ? day : new Date(day.getFullYear(), day.getMonth() + 1, 0);
          ends.push(iso(end) < to ? iso(end) : to);
          day = new Date(end.getFullYear(), end.getMonth(), end.getDate() + 1);
        }
        const periods = ends.map((end, index) => ({
          start: end,
          end,
          complete: end < to,
          total: (12_000 + 10 * index).toFixed(2),
          accounts: [],
        }));
        sent.push({interval, from, periods});
        return fulfillJson(route, {baseCurrency: 'EUR', interval, periods});
      },
    );
    const label = (date: string) => {
      const day = new Date(`${date}T00:00:00`);
      return [
        day.getDate(),
        day.toLocaleDateString('en-US', {month: 'short'}),
        ...(day.getFullYear() === now.getFullYear() ? [] : [day.getFullYear()]),
      ].join(' ');
    };
    await page.goto('/accounts');
    const total = page.getByTestId('accounts-total');
    const headline = page.getByTestId('accounts-total-figure');
    const note = total.getByTestId('balance-change');
    const chart = total.locator('[data-slot="chart"]');
    const rows = total.getByRole('table').getByRole('row');
    const range = total.getByRole('radiogroup', {name: 'Balance range'});
    const latest = () => sent[sent.length - 1];

    await expect(range.getByRole('radio', {name: '1 year'})).toBeChecked();
    await expect(rows).toHaveCount(13);
    expect(latest().interval).toBe('month');
    await expect(note).toHaveText(`+€110 since ${label(latest().periods[0].end)}`);
    // A steady balance far from zero: the scale fits the line instead of starting at zero.
    await expect(chart.getByText('€12,000', {exact: true})).toBeVisible();
    await expect(chart.getByText('€0', {exact: true})).toHaveCount(0);

    const today = (await headline.textContent())!;
    const box = await boxOf(chart);
    const {periods} = latest();
    await page.mouse.move(box.x + box.width - 18, box.y + box.height / 2);
    await expect(headline).toHaveText(euros(Number(periods[periods.length - 1].total)));
    await expect(note).toHaveText('So far today');
    await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
    await expect(note).toHaveText(/^On /);
    const when = (await note.textContent())!.replace(/^On /, '');
    const pointed = periods.find(({end}) => label(end) === when);
    expect(pointed).toBeDefined();
    await expect(headline).toHaveText(euros(Number(pointed!.total)));
    await page.mouse.move(0, 0);
    await expect(headline).toHaveText(today);
    await expect(note).toContainText('since');

    await range.getByRole('radio', {name: '3 months'}).click();
    await expect(page).toHaveURL(/\/accounts\?range=3m$/);
    await expect(rows).toHaveCount(latest().periods.length + 1);
    expect(latest().interval).toBe('day');
    expect(latest().periods.length).toBeGreaterThan(88);
    await expect(note).toContainText(`since ${label(latest().from)}`);

    await range.getByRole('radio', {name: 'All time'}).click();
    await expect(page).toHaveURL(/\/accounts\?range=all$/);
    await expect(rows).toHaveCount(22);
    expect(latest().interval).toBe('month');
    await expect(note).toContainText(`since ${label(latest().periods[0].end)}`);

    await range.getByRole('radio', {name: '1 year'}).click();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(rows).toHaveCount(13);
  });

  test.describe('in a fixed time zone', () => {
    test.use({timezoneId: 'Europe/Amsterdam'});

    test('the total counts its change from the first point that holds every account’s money, while its line keeps the earlier points', async ({
      page,
    }) => {
      await page.clock.setFixedTime(new Date('2026-12-13T10:00:00Z'));
      const monthEnds = Array.from({length: 11}, (_, month) =>
        format(new Date(2026, month + 1, 0), 'yyyy-MM-dd'),
      );
      const months = [...monthEnds, '2026-12-13'];
      const points = (ends: string[], total: (end: string) => [string, number]) =>
        ends.map((end) => {
          const [amount, unknownBalances] = total(end);
          return {
            start: ends === months ? `${end.slice(0, 7)}-01` : end,
            end,
            complete: end < '2026-12-13',
            total: amount,
            unknownBalances,
            accounts: [
              {
                id: CHECKING.id,
                balance: end < '2026-12-01' ? '5000.00' : '5200.00',
                ownBalance: end < '2026-12-01' ? '5000.00' : '5200.00',
              },
            ],
          };
        });
      // A second account, which already held €10,000, has history from September on; €200 comes in during December.
      let year = points(months, (end) => {
        if (end < '2026-09-01') return ['5000.00', 1];
        return [end < '2026-12-01' ? '15000.00' : '15200.00', 0];
      });
      const days = points(['2026-12-10', '2026-12-11', '2026-12-12', '2026-12-13'], (end) =>
        end < '2026-12-12' ? ['5000.00', 1] : [end < '2026-12-13' ? '15000.00' : '14950.00', 0],
      );
      const allTime = points(months, (end) =>
        end < '2026-12-13' ? ['5000.00', 1] : ['15200.00', 0],
      );
      await mockAccountsApi(page, () => ({connections: [MOCK_CONNECTION], imports: []}));
      await page.route(
        (url) => url.origin === API_URL && url.pathname === '/bank-transactions/balance-trend',
        (route) => {
          const query = new URL(route.request().url()).searchParams;
          const interval = query.get('interval') === 'day' ? 'day' : 'month';
          const month = query.get('from') === '2026-01-01' ? year : allTime;
          return fulfillJson(route, {
            baseCurrency: 'EUR',
            interval,
            periods: interval === 'day' ? days : month,
          } satisfies BankBalanceTrend);
        },
      );
      await page.goto('/accounts');
      const total = page.getByTestId('accounts-total');
      const note = total.getByTestId('balance-change');
      const rows = total.getByRole('table').getByRole('row');
      const range = total.getByRole('radiogroup', {name: 'Balance range'});

      await expect(note).toHaveText('+€200 since 30 Sep');
      await expect(rows).toHaveCount(13);
      await expect(rows.nth(1)).toContainText('€5,000');

      await range.getByRole('radio', {name: '3 months'}).click();
      await expect(note).toHaveText('−€50 since 12 Dec');
      await expect(rows).toHaveCount(5);

      // Only the newest point holds both accounts, so nothing compares with it.
      await range.getByRole('radio', {name: 'All time'}).click();
      await expect(rows).toHaveCount(13);
      await expect(note).toHaveCount(0);
      await expect(page.getByTestId('accounts-total-figure')).toBeVisible();

      await page.goto(`/accounts?accountId=${CHECKING.id}`);
      await expect(page.getByTestId('account-panel').getByTestId('balance-change')).toHaveText(
        '+€200 since 31 Jan',
      );

      // An account that starts from zero leaves no balance unknown, so what it holds is a gain.
      year = points(months, (end) => [end < '2026-09-01' ? '5000.00' : '15000.00', 0]);
      await page.goto('/accounts');
      await expect(note).toHaveText('+€10,000 since 31 Jan');
    });

    test("an account's panel draws and reads out its balance line in the account's own currency, over a range of its own", async ({
      page,
    }) => {
      await page.setViewportSize({width: 1280, height: 900});
      const pounds = {
        ...CHECKING,
        id: '00000000-0000-4000-8000-000000000431',
        details: 'Example Pound Account',
        currency: 'GBP',
        currentBalanceAmount: '2550.00',
        currentBalanceInBaseCurrency: '2983.50',
      };
      await mockAccountsApi(page, () => ({
        connections: [{...MOCK_CONNECTION, bankAccounts: [pounds]}],
        imports: [],
        trend: balanceTrend([{id: pounds.id, start: 2000, step: 50, rate: 1.17}]),
      }));
      const dayRequests: {from: string; to: string}[] = [];
      await page.route(
        (url) =>
          url.origin === API_URL &&
          url.pathname === '/bank-transactions/balance-trend' &&
          url.searchParams.get('interval') === 'day',
        (route) => {
          const url = new URL(route.request().url());
          const to = url.searchParams.get('to')!;
          dayRequests.push({from: url.searchParams.get('from')!, to});
          const trend = balanceTrend([{id: pounds.id, start: 2500, step: 50, rate: 1.17}], 2);
          const periods = trend.periods.map((period, index) => {
            const end = format(addDays(parseISO(to), index - 1), 'yyyy-MM-dd');
            return {...period, start: end, end};
          });
          return fulfillJson(route, {
            ...trend,
            interval: 'day',
            periods,
          } satisfies BankBalanceTrend);
        },
      );
      // A fixed clock keeps the request's window and the day checked below on one date across midnight.
      await page.clock.setFixedTime(new Date());
      await page.goto(`/accounts?accountId=${pounds.id}`);
      const panel = page.getByTestId('account-panel');
      const headline = panel.getByTestId('account-balance');
      const note = panel.getByTestId('balance-change');
      const chart = panel.locator('[data-slot="chart"]');
      await expect(headline).toHaveText('£2,550.00');
      await expect(note).toHaveText(/^\+£550 since /);
      await expect(chart).toHaveAccessibleName('Balance at each month end, from £2,000 to £2,550.');
      await expect(panel.getByRole('table')).toHaveAccessibleName(
        'Balance at each month end, from £2,000 to £2,550.',
      );
      const ticks = chart.locator('.recharts-cartesian-axis-tick-value');
      await expect(ticks.filter({hasText: '£'}).first()).toBeVisible();
      await expect(ticks.filter({hasText: '€'})).toHaveCount(0);

      const box = await boxOf(chart);
      await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      await expect(note).toHaveText(/^On /);
      await expect(headline).toHaveText(/^£2,[0-9]{3}\.00$/);
      await expect(headline).not.toHaveText('£2,550.00');
      await page.mouse.move(0, 0);
      await expect(headline).toHaveText('£2,550.00');

      const totalRange = page
        .getByTestId('accounts-total')
        .getByRole('radiogroup', {name: 'Balance range'});
      const panelThreeMonths = panel
        .getByRole('radiogroup', {name: 'Balance range'})
        .getByRole('radio', {name: '3 months'});
      await panelThreeMonths.click();
      await expect(panelThreeMonths).toBeChecked();
      await expect(totalRange.getByRole('radio', {name: '1 year'})).toBeChecked();
      await expect(page).toHaveURL(new RegExp(`/accounts\\?accountId=${pounds.id}$`));
      await expect(chart).toHaveAccessibleName('Balance at each day end, from £2,500 to £2,550.');
      const today = await page.evaluate(() => new Date().toLocaleDateString('sv'));
      expect(dayRequests).toEqual([
        {from: format(addDays(addMonths(parseISO(today), -3), 1), 'yyyy-MM-dd'), to: today},
      ]);
    });
  });

  test.describe('on a touch phone', () => {
    test.use({hasTouch: true, isMobile: true, viewport: {width: 390, height: 844}});

    test('explains blocked removal in the drawer', async ({page}) => {
      await mockAccountsApi(page, () => ({
        connections: [{...MOCK_CONNECTION, syncStatus: 'RUNNING'}],
      }));
      await storeTheme(page, 'light');
      // An old account link opens the account in its sheet.
      await page.goto(`/accounts/${CHECKING.id}`);
      await expectTheme(page, 'light');
      await expect(page).toHaveURL(new RegExp(`/accounts\\?accountId=${CHECKING.id}$`));
      const sheet = page.getByTestId('account-sheet');
      await animationsSettled(sheet);
      await expectOnCard(sheet);
      await storeTheme(page, 'dark');
      await page.reload();
      await expectTheme(page, 'dark');
      await animationsSettled(sheet);
      await expectOnCard(sheet);
      await sheet.getByRole('button', {name: 'Remove Mock ASPSP'}).tap();
      const drawer = page.getByRole('dialog', {name: 'Remove Mock ASPSP?'});
      const reason = drawer.getByRole('status');
      await expect(reason).toHaveText(SYNC_IN_PROGRESS_REMOVAL);
      const box = await boxOf(reason);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(390);
      await expect(drawer.getByTestId(`remove-bank-confirm-${MOCK_CONNECTION.id}`)).toBeDisabled();
    });

    test("an imported card's balance line keeps zero in view and runs faint past its last covered day, and a tap pins a point in the headline with a link to its transactions", async ({
      page,
    }) => {
      const account = {
        ...CHECKING,
        id: '00000000-0000-4000-8000-000000000421',
        details: 'Example Pocket',
        balanceSource: 'file' as const,
      };
      const now = new Date();
      const covered = new Date(now.getTime() - 70 * 24 * 60 * 60_000);
      const coveredDay = `${covered.getFullYear()}-${String(covered.getMonth() + 1).padStart(2, '0')}-${String(covered.getDate()).padStart(2, '0')}`;
      const coveredLabel = [
        covered.getDate(),
        covered.toLocaleDateString('en-US', {month: 'short'}),
        ...(covered.getFullYear() === now.getFullYear() ? [] : [covered.getFullYear()]),
      ].join(' ');
      await mockAccountsApi(page, () => ({
        connections: [importedFiles([account])],
        imports: [],
        coveredThrough: {[account.id]: coveredDay},
        trend: balanceTrend([{id: account.id, start: -5000, step: 400}]),
      }));
      await page.goto(`/accounts?accountId=${account.id}`);
      const panel = page.getByTestId('account-panel');
      const chart = panel.locator('[data-slot="chart"]');

      // One curve, solid up to the covered day and faint and dashed after it.
      const curves = chart.locator('path.recharts-area-curve:not([stroke="none"])');
      await expect(curves).toHaveCount(2);
      const lines = await curves.evaluateAll((paths) =>
        paths.map((path) => ({
          d: path.getAttribute('d'),
          dashed: path.getAttribute('stroke-dasharray') !== null,
          opacity: path.getAttribute('stroke-opacity'),
        })),
      );
      expect(lines.map(({dashed, opacity}) => ({dashed, opacity}))).toEqual([
        {dashed: false, opacity: null},
        {dashed: true, opacity: '0.4'},
      ]);
      expect(lines[0].d).toBe(lines[1].d);
      // The cut sits at the covered day, as far between the two month ends around it as its days into that month.
      const ends = (lines[0].d ?? '').match(/-?[\d.]+/g)!.map(Number);
      const step = (ends[ends.length - 2] - ends[0]) / 11;
      const dayOf = (date: string) => new Date(`${date}T00:00:00Z`).getTime();
      const periodEnds = balanceTrend([]).periods.map(({end}) => dayOf(end));
      const after = periodEnds.findIndex((end) => end > dayOf(coveredDay));
      const position =
        after -
        1 +
        (dayOf(coveredDay) - periodEnds[after - 1]) / (periodEnds[after] - periodEnds[after - 1]);
      const cut = Number(
        await panel.locator('clipPath[id$="-settled"] rect').getAttribute('width'),
      );
      expect(Math.abs(cut - (ends[0] + position * step))).toBeLessThan(1);
      const rows = panel.getByRole('table').getByRole('row');
      await expect(rows.nth(1)).not.toContainText('no data');
      await expect(rows.last()).toContainText(`, no data after ${coveredLabel}`);
      // Below zero, the scale runs through zero.
      await expect(chart.getByText('€0', {exact: true})).toBeVisible();

      const url = page.url();
      const headline = panel.getByTestId('account-balance');
      const note = panel.getByTestId('balance-change');
      const today = await headline.textContent();
      const box = await boxOf(chart);
      await page.touchscreen.tap(box.x + box.width - 20, box.y + box.height / 2);
      await expect(headline).toHaveText(euros(-600));
      await expect(note).toContainText(`No data after ${coveredLabel}`);
      await expect(panel.getByTestId('balance-readout')).toHaveCount(0);
      await expect(page).toHaveURL(url);
      // A tap anywhere else lets go of the point.
      await panel.getByRole('heading', {name: 'Example Pocket'}).tap();
      await expect(headline).toHaveText(today!);
      await expect(note).toContainText('since');

      await page.touchscreen.tap(box.x + box.width - 20, box.y + box.height / 2);
      await note.getByRole('button', {name: 'Open in Transactions'}).tap();
      await expect(page).toHaveURL(/\/transactions\?/);
      expect(new URL(page.url()).searchParams.get('bankAccountIds')).toBe(
        JSON.stringify([account.id]),
      );
    });
  });

  for (const {width, theme} of [
    {width: 1440, theme: 'light'},
    {width: 390, theme: 'dark'},
    {width: 320, theme: 'light'},
  ] as const) {
    test(`connects, refreshes on opening, and removes a mock bank account at ${width}px in ${theme}`, async ({
      page,
    }, testInfo) => {
      test.setTimeout(20_000);
      await page.setViewportSize({width, height: 900});
      await page.emulateMedia({reducedMotion: 'reduce'});
      await storeTheme(page, theme);
      const logo = {metadataUrl: '/bank-connections/aspsps/logos/NL/mock'};
      await mockJson(page, '**/bank-connections/aspsps/logos/NL/mock', {
        url: '/example-neutral.svg',
      });
      await page.route('**/example-neutral.svg', (route) =>
        route.fulfill({
          status: 200,
          contentType: 'image/svg+xml',
          body: `<svg xmlns="http://www.w3.org/2000/svg" width="160" height="40"><rect width="160" height="40" fill="#000000"/></svg>`,
        }),
      );
      let connectionPersisted = false;
      let connectionDeleted = false;
      let refreshed = false;
      let refreshRequests = 0;
      let releaseRefresh!: () => void;
      const refreshHeld = new Promise<void>((resolve) => (releaseRefresh = resolve));
      let authorizationRequest: {aspspName: string; aspspCountry: string} | undefined;
      let callbackRequest: URL | undefined;
      let callbackRedirectUrl = '';
      let providerCallbackUrl = '';

      await page.route('https://enablebanking.com/brands/NL/Mock-ASPSP/', (route) =>
        route.fulfill({status: 200, contentType: 'image/png', body: PROVIDER_LOGO_PNG}),
      );
      await page.route(`**/bank-connections/${MOCK_CONNECTION.id}/refresh`, async (route) => {
        expect(route.request().method()).toBe('POST');
        expect(route.request().postData()).toBeNull();
        refreshRequests++;
        await refreshHeld;
        refreshed = true;
        await fulfillJson(route, REFRESH_RESULT);
      });

      await mockJson(page, '**/bank-connections/aspsps', [
        {
          ...TARGET_ASPSP,
          logo,
          logoUrl: 'https://enablebanking.com/brands/NL/Mock-ASPSP/',
        },
      ]);

      // The account page's own reads; the connections answer below.
      await mockAccountsApi(page, () => ({connections: []}));
      await routeBankConnectionsApi(page, async (route) => {
        if (route.request().method() !== 'GET') {
          await route.continue();
          return;
        }
        await fulfillJson(
          route,
          connectionPersisted && !connectionDeleted
            ? [
                {
                  ...MOCK_CONNECTION,
                  logo,
                  lastSyncedAt: refreshed ? REFRESH_RESULT.finishedAt : null,
                  lastSuccessfulSyncAt: refreshed ? REFRESH_RESULT.finishedAt : null,
                  bankAccounts: MOCK_CONNECTION.bankAccounts.map((account) => ({
                    ...account,
                    currentBalanceAmount: refreshed ? '1000.00' : account.currentBalanceAmount,
                  })),
                },
              ]
            : [],
        );
      });

      await page.route('**/bank-connections/authorize', async (route) => {
        authorizationRequest = route.request().postDataJSON() as {
          aspspName: string;
          aspspCountry: string;
        };
        await fulfillJson(route, {authorizationUrl: `${MOCK_PROVIDER_ORIGIN}/consent`}, 201);
      });

      await page.route('**/bank-connections/callback**', async (route) => {
        callbackRequest = new URL(route.request().url());
        connectionPersisted = true;
        await fulfillRedirect(route, callbackRedirectUrl);
      });

      await page.route(`${MOCK_PROVIDER_ORIGIN}/consent`, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: `<!doctype html>
<html>
  <body>
    <h1>Enable Banking</h1>
    <p>Mock ASPSP authorization</p>
    <button type="button" id="continue">Continue with authentication</button>
    <script>
      document.querySelector('#continue').addEventListener('click', () => {
        window.location.href = ${JSON.stringify(`${MOCK_PROVIDER_ORIGIN}/accounts`)};
      });
    </script>
  </body>
</html>`,
        });
      });

      await page.route(`${MOCK_PROVIDER_ORIGIN}/accounts`, async (route) => {
        await route.fulfill({
          status: 200,
          contentType: 'text/html',
          body: `<!doctype html>
<html>
  <body>
    <h1>Please select the account</h1>
    <label>
      <input type="checkbox" name="account" value="mock-account" />
      Mock current account
    </label>
    <button type="button" id="authorize">Authorize</button>
    <script>
      document.querySelector('#authorize').addEventListener('click', () => {
        window.location.href = ${JSON.stringify(providerCallbackUrl)};
      });
    </script>
  </body>
</html>`,
        });
      });

      await page.route(`**/bank-connections/${MOCK_CONNECTION.id}`, async (route) => {
        if (route.request().method() !== 'DELETE') {
          await route.continue();
          return;
        }

        expect(route.request().postDataJSON()).toEqual({confirmation: 'DELETE'});
        connectionDeleted = true;
        await route.fulfill({status: 204, body: ''});
      });

      await page.goto('/accounts');
      await expectTheme(page, theme);
      callbackRedirectUrl = new URL('/accounts?result=connected', page.url()).toString();
      const providerCallback = new URL('/bank-connections/callback', page.url());
      providerCallback.searchParams.set('state', 'mock-authorization-state');
      providerCallback.searchParams.set('code', 'mock-provider-code');
      providerCallbackUrl = providerCallback.toString();
      await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();

      await connectThroughPicker(page, {name: TARGET_ASPSP.name, countryLabel: 'Netherlands'});

      await expect
        .poll(() => authorizationRequest)
        .toEqual({
          aspspName: TARGET_ASPSP.name,
          aspspCountry: TARGET_ASPSP.country,
        });
      await expect(page).toHaveURL(`${MOCK_PROVIDER_ORIGIN}/consent`);
      await page.getByRole('button', {name: 'Continue with authentication'}).click();

      await expect(page).toHaveURL(`${MOCK_PROVIDER_ORIGIN}/accounts`);
      await expect(page.getByRole('heading', {name: 'Please select the account'})).toBeVisible();
      await page.getByRole('checkbox', {name: 'Mock current account'}).check();
      await page.getByRole('button', {name: 'Authorize', exact: true}).click();

      await expect(page.getByText('Bank connection added', {exact: true})).toBeVisible();
      await expect(page).toHaveURL(/\/accounts$/);
      await expect.poll(() => callbackRequest?.searchParams.get('code')).toBe('mock-provider-code');
      expect(callbackRequest?.searchParams.get('state')).toBe('mock-authorization-state');
      expect(connectionPersisted).toBe(true);

      const row = accountRow(page, CHECKING.id);
      await expect(row).toBeVisible();
      await expect(row).toContainText('Current account · ••1234');
      const bankPlate = page
        .getByRole('region', {name: TARGET_ASPSP.name})
        .getByTestId('account-bank-logo');
      await expect(bankPlate).toHaveCSS(
        'background-color',
        theme === 'light' ? 'rgb(255, 255, 255)' : 'rgb(239, 239, 241)',
      );
      await expect(bankPlate).toHaveCSS('border-top-width', '1px');
      await expect(bankPlate).toHaveCSS('border-top-color', 'rgb(212, 212, 217)');
      const themedImage = bankPlate.locator('img:visible');
      await expect(themedImage).toHaveAttribute('src', /example-neutral\.svg$/);
      await expect(themedImage).toHaveJSProperty('naturalWidth', 160);
      await expect(page.getByTestId(/^account-row-/)).toHaveCount(2);
      await expectNoHorizontalOverflow(page);
      const panel = await openAccount(page, CHECKING.id);
      await expect(panelRow(panel, 'Access until')).toContainText('1 Jan 2030');
      await panel.getByRole('button', {name: `Remove ${TARGET_ASPSP.name}`}).click();
      const dialog = page.getByRole('dialog', {name: `Remove ${TARGET_ASPSP.name}?`});
      await chooseDeleteEverything(dialog);
      const confirm = page.getByTestId(`remove-bank-confirm-${MOCK_CONNECTION.id}`);
      try {
        await expect.poll(() => refreshRequests).toBe(1);
        await page.screenshot({
          path: testInfo.outputPath(`refresh-pending-${width}-${theme}.png`),
          fullPage: true,
        });
        // The opening refresh holds removal back until it settles.
        await expect(dialog.getByRole('status')).toHaveText(SYNC_IN_PROGRESS_REMOVAL);
        await expect(confirm).toBeDisabled();
        expect(refreshRequests).toBe(1);
      } finally {
        releaseRefresh();
      }
      await expect(panel.getByTestId('account-balance')).toContainText('€1,000.00');
      await expect(panel.locator('header').getByText('Account', {exact: true})).toBeVisible();
      await expectNoHorizontalOverflow(page);
      await expect(confirm).toBeEnabled();
      await page.screenshot({
        path: testInfo.outputPath(`refresh-complete-${width}-${theme}.png`),
        fullPage: true,
      });
      await confirm.click();

      await expect(page.getByText('Bank connection removed', {exact: true})).toBeVisible();
      await expect.poll(() => connectionDeleted).toBe(true);
      await expect(page).toHaveURL(/\/accounts$/);
      await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
    });
  }

  test('lists imported accounts under their bank or Unknown bank, offers a newer file for a stale one, and changes an account’s bank', async ({
    page,
  }) => {
    const imported = (id: string, details: string, bankName: string | null) => ({
      ...CHECKING,
      id,
      details,
      maskedIdentifier: null,
      bankName,
      balanceSource: 'file' as const,
    });
    const sameBank = imported('00000000-0000-4000-8000-000000000411', 'Example Card', 'mock aspsp');
    const stale = imported('00000000-0000-4000-8000-000000000412', 'Example Wallet', 'ING');
    const unknown = imported('00000000-0000-4000-8000-000000000413', 'Example Savings', null);
    const synced = {
      ...MOCK_CONNECTION,
      lastSuccessfulSyncAt: new Date(Date.now() - 150 * 60_000).toISOString(),
    };
    const {connections, updates} = await mockAccountSettings(page, [
      synced,
      importedFiles([sameBank, stale, unknown]),
    ]);
    const day = (daysAgo: number) =>
      new Date(Date.now() - daysAgo * 24 * 60 * 60_000).toISOString().slice(0, 10);
    await mockAccountsApi(page, () => ({
      connections: connections(),
      imports: [],
      coveredThrough: {[sameBank.id]: day(400), [stale.id]: day(40), [unknown.id]: day(5)},
    }));
    const ingLogo = 'https://enablebanking.com/brands/NL/ING/';
    const mockLogo = 'https://enablebanking.com/brands/NL/Mock-ASPSP/';
    await page.route(`${API_URL}/bank-connections/aspsps`, (route) =>
      fulfillJson(route, [
        {name: 'ING', country: 'NL', logoUrl: ingLogo},
        {...TARGET_ASPSP, logoUrl: mockLogo},
      ]),
    );
    await page.route('https://enablebanking.com/brands/NL/**', (route) =>
      route.fulfill({
        status: 200,
        contentType: 'image/svg+xml',
        headers: {'Access-Control-Allow-Origin': '*'},
        body: MONOCHROME_LOGO_SVG,
      }),
    );
    await page.goto('/accounts');

    // A bank's imported accounts sit under it, after its synced ones; a spelling of its name still meets it.
    const mock = page.getByRole('region', {name: 'Mock ASPSP'});
    await expect(mock.getByTestId('account-freshness')).toHaveText('Synced 2h ago');
    await expect(mock.getByTestId(/^account-row-/)).toHaveCount(3);
    // Beside a bank that syncs, an old imported account, often a closed one, keeps its date muted and asks for nothing.
    const oldImport = mock
      .getByTestId(/^account-row-/)
      .last()
      .getByTestId('row-freshness')
      .filter({visible: true});
    await expect(oldImport).toContainText('Imported · up to');
    await expect(oldImport).toHaveAttribute('data-tone', 'quiet');
    await expect(mock.getByTestId('bank-problem')).toHaveCount(0);
    const example = page.getByRole('region', {name: 'ING'});
    // A bank only imported shows the logo of the connectable bank of its name.
    await expect(example.getByTestId('account-bank-logo').locator('img:visible')).toHaveAttribute(
      'src',
      ingLogo,
    );
    const staleLine = example.getByTestId('bank-problem');
    await expect(staleLine).toContainText('Imported · up to');
    await expect(staleLine).toContainText('40 days ago');
    const unknownBank = page.getByRole('region', {name: 'Unknown bank'});
    await expect(unknownBank.getByTestId('account-freshness')).toContainText('Imported · up to');
    await expect(page.locator('[data-testid^="bank-group-"]').last()).toHaveAccessibleName(
      'Unknown bank',
    );
    // An import that is due counts as nothing the bank needs.
    await expect(page.getByTestId('accounts-attention-count')).toHaveCount(0);

    await staleLine.getByRole('button', {name: 'Import a newer file'}).click();
    await expect(page.getByTestId('add-data-sheet')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByTestId('add-data-sheet')).toBeHidden();

    const panel = await openAccount(page, unknown.id);
    await expect(panel).toContainText('Unknown bank');
    const picker = panel.getByTestId('account-bank-picker');
    await expect(picker).toHaveText('Choose a bank');
    await picker.click();
    const choices = page.getByRole('listbox');
    await expect(choices.getByRole('option')).toHaveText(['ING', 'Mock ASPSP']);
    const corners = await example
      .getByTestId('account-bank-logo')
      .evaluate((logo) => getComputedStyle(logo).borderRadius);
    for (const logo of await choices.getByTestId('bank-logo').all())
      await expect(logo).toHaveCSS('border-radius', corners);
    await expect(
      choices.getByRole('option', {name: 'Mock ASPSP'}).locator('img:visible'),
    ).toHaveAttribute('src', mockLogo);
    await expect(
      choices.getByRole('option', {name: 'ING', exact: true}).locator('img:visible'),
    ).toHaveAttribute('src', ingLogo);
    await expect(
      page.getByText('Files you import into this account later need to come from this bank.'),
    ).toBeVisible();
    await page.getByRole('combobox', {name: 'Search banks'}).fill('Example Savings Bank');
    await choices.getByRole('option', {name: 'Use "Example Savings Bank"'}).click();
    // A typed bank with no logo shows its initials, as on its heading.
    await expect(picker).toHaveText('ESExample Savings Bank');
    await expect(picker.getByTestId('bank-logo')).toHaveCSS('border-radius', corners);
    await expect(
      page
        .getByRole('region', {name: 'Example Savings Bank'})
        .getByTestId(`account-row-${unknown.id}`),
    ).toBeVisible();
    await expect(page.getByRole('region', {name: 'Unknown bank'})).toHaveCount(0);

    await picker.click();
    await choices.getByRole('option', {name: 'ING', exact: true}).click();
    await expect(example.getByTestId(`account-row-${unknown.id}`)).toBeVisible();
    expect(updates).toEqual([{bankName: 'Example Savings Bank'}, {bankName: 'ING'}]);
    // Accounts that end on different days: the one due asks for a newer file, and its row keeps its date.
    await expect(staleLine).toContainText('40 days ago');
    await expect(staleLine.getByRole('button', {name: 'Import a newer file'})).toBeVisible();
    await expect(
      accountRow(page, stale.id).getByTestId('row-freshness').filter({visible: true}),
    ).toHaveAttribute('data-tone', 'warning');
    await expect(
      accountRow(page, unknown.id).getByTestId('row-freshness').filter({visible: true}),
    ).toHaveAttribute('data-tone', 'ok');
    await expectAccessible(page);
  });

  test('asks to reconnect every bank when all their access has ended, even one, and counts and shows each bank that needs attention', async ({
    page,
  }) => {
    await page.setViewportSize({width: 390, height: 844});
    const second = {
      ...MOCK_CONNECTION,
      id: '00000000-0000-4000-8000-000000000098',
      aspspName: 'Example Bank',
      status: 'EXPIRED' as const,
      bankAccounts: [{...CHECKING, id: '00000000-0000-4000-8000-000000000198'}],
    };
    // Every account of this one is hidden: the bank still shows, to be reconnected.
    const allHidden = {
      ...MOCK_CONNECTION,
      id: '00000000-0000-4000-8000-000000000099',
      aspspName: 'Example Savings Bank',
      status: 'EXPIRED' as const,
      bankAccounts: [{...CHECKING, id: '00000000-0000-4000-8000-000000000199', isHidden: true}],
    };
    let connections = [{...MOCK_CONNECTION, status: 'EXPIRED' as const}, second, allHidden];
    await mockAccountsApi(page, () => ({connections}));
    await page.goto('/accounts');
    await expect(page.getByTestId('accounts-reconnect-all')).toHaveText(
      'Reconnect your banks to sync them again.',
    );
    const count = page.getByTestId('accounts-attention-count');
    // Phones keep only the number beside the title.
    await expect(count).toHaveAccessibleName('3 banks need attention');
    await expect(count).toHaveText('3 banks need attention');
    expect((await boxOf(count)).width).toBeLessThan(80);
    await expect(attentionLines(page)).toHaveCount(3);
    for (const line of await attentionLines(page).all())
      await expect(line.getByRole('button', {name: 'Reconnect'})).toBeVisible();
    await expect(
      page
        .getByRole('region', {name: 'Example Savings Bank'})
        .getByRole('button', {name: 'Reconnect'}),
    ).toBeVisible();
    await expectNoHorizontalOverflow(page);

    connections = [{...MOCK_CONNECTION, status: 'EXPIRED' as const}];
    await page.reload();
    await expect(count).toHaveText('1 bank needs attention');
    await expect(page.getByTestId('accounts-reconnect-all')).toHaveText(
      'Reconnect your bank to sync it again.',
    );
  });

  for (const width of [1440, 390]) {
    test(`asks once after a bank's approval which imported account joins which of its accounts, then keeps a Review line until answered, at ${width}px`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      // The bank names both accounts for their holder, as many do.
      const bank = {
        ...MOCK_CONNECTION,
        bankAccounts: MOCK_CONNECTION.bankAccounts.map((account) => ({
          ...account,
          name: 'K. Example',
          details: null,
          cashAccountType: 'CACC',
        })),
      };
      const [checking, savings] = bank.bankAccounts;
      const importedAccount = (id: string, details: string) => ({
        ...CHECKING,
        id,
        details,
        bankName: 'Mock ASPSP',
      });
      const card = importedAccount('00000000-0000-4000-8000-000000000421', 'Example Current');
      const wallet = importedAccount('00000000-0000-4000-8000-000000000423', 'Example Wallet');
      const pot = importedAccount('00000000-0000-4000-8000-000000000422', 'Example Pot');
      const files = importedFiles([card, wallet, pot]);
      let joined = false;
      let failJoin = true;
      const later = {
        ...MOCK_CONNECTION,
        id: '00000000-0000-4000-8000-000000000095',
        aspspName: 'Example Bank',
        createdAt: '2026-02-01T00:00:00.000Z',
        bankAccounts: [{...CHECKING, id: '00000000-0000-4000-8000-000000000195'}],
      };
      let approvedLater = false;
      const answers: unknown[] = [];
      const candidate = (
        importedAccountId: string,
        syncedAccountId: string,
        match: BankAccountJoinCandidate['match'],
        importedTransactionCount: number,
        importedFrom: string,
        importedThrough: string,
      ): BankAccountJoinCandidate => ({
        importedAccountId,
        syncedAccountId,
        syncedConnectionId: MOCK_CONNECTION.id,
        match,
        importedTransactionCount,
        importedFrom,
        importedThrough,
      });
      const candidates = [
        candidate(card.id, checking.id, 'iban', 212, '2025-01-03', '2025-10-31'),
        candidate(wallet.id, savings.id, 'bank', 1, '2025-06-01', '2025-06-01'),
        // One imported account may be either of two: one choice between them.
        candidate(pot.id, savings.id, 'bank', 38, '2025-01-02', '2025-10-31'),
        candidate(pot.id, checking.id, 'bank', 38, '2025-01-02', '2025-10-31'),
      ];
      await mockAccountsApi(page, () => ({
        connections: [...(joined ? [bank] : [bank, files]), ...(approvedLater ? [later] : [])],
        imports: [],
        coveredThrough: {[card.id]: '2025-10-31'},
        joinCandidates: joined ? [] : candidates,
      }));
      await page.route(`${API_URL}/bank-connections/join`, async (route) => {
        answers.push(route.request().postDataJSON());
        if (failJoin) {
          failJoin = false;
          return fulfillJson(route, {statusCode: 500, message: 'Internal server error'}, 500);
        }
        joined = true;
        await route.fulfill({status: 204, body: ''});
      });

      await page.goto('/accounts?result=connected');
      let dialog = page.getByRole('dialog', {name: 'Join accounts you already import?'});
      await expect(dialog).toContainText(
        'Joining turns the two into one account. Your imported transactions stay, and new ones come from Mock ASPSP. ' +
          "For days that are in both, Wisp keeps Mock ASPSP's transactions, with your categories, notes and tags.",
      );
      // The question confirms the connection, so no toast covers it.
      expect(await countAfterToasts(page, page.getByText('Bank connection added'))).toBe(0);
      const entries = dialog.getByTestId('join-pairs').locator(':scope > li');
      await expect(entries).toHaveCount(3);
      await expectListCentred(dialog);
      await expect(entries.nth(0)).toContainText(
        'Example CurrentImported · 212 transactions, 3 Jan 2025 to 31 Oct 2025',
      );
      await expect(entries.nth(0)).toContainText('Current account ••1234Synced');
      await expect(entries.nth(0)).toContainText('Same IBAN');
      await expect(entries.nth(0).getByRole('checkbox')).toBeChecked();
      await expect(entries.nth(1)).toContainText(
        'Example WalletImported · 1 transaction, 1 Jun 2025',
      );
      await expect(entries.nth(1)).toContainText('Current account ••5678Synced');
      await expect(entries.nth(1)).toContainText('Same bank and currency');
      await expect(entries.nth(1).getByRole('checkbox')).not.toBeChecked();
      const into = dialog.getByRole('group', {name: 'Join Example Pot into'});
      await expect(into.getByRole('radio')).toHaveCount(3);
      const option = (text: string) => into.locator('label').filter({hasText: text});
      await expect(into.getByRole('radio', {name: 'Keep apart'})).toBeChecked();
      await expect(dialog).toContainText(
        "Joining can't be undone. Accounts you leave unticked stay apart, and Wisp won't ask about them again.",
      );
      await expectNoHorizontalOverflow(page);
      await dialog.getByRole('button', {name: 'Not now'}).click();
      await expect(dialog).toBeHidden();
      expect(answers).toEqual([]);

      // Another bank approved later, with nothing to join, is confirmed by the toast.
      approvedLater = true;
      await page.goto('/accounts?result=connected');
      await expect(page.getByText('Bank connection added')).toBeVisible();
      await expect(page.getByRole('region', {name: 'Example Bank'})).toBeVisible();
      await expect(dialog).toHaveCount(0);

      const review = page.getByTestId('join-review-line');
      await expect(review).toHaveText('You may already import 3 of these accountsReview');
      // While a join is open, the imported account's date is no warning.
      await expect(
        accountRow(page, card.id).getByTestId('row-freshness').filter({visible: true}),
      ).toHaveAttribute('data-tone', 'quiet');
      await review.getByRole('button', {name: 'Review'}).click();
      dialog = page.getByRole('dialog', {name: 'Join accounts you already import?'});
      const confirm = dialog.getByRole('button', {name: /^Join|^Keep all apart/});
      await expect(confirm).toHaveText('Join 1 account');
      await entries.nth(1).getByRole('checkbox').click();
      await expect(confirm).toHaveText('Join 2 accounts');
      await option('••5678').click();
      await expect(confirm).toHaveText('Join 3 accounts');
      await option('••1234').click();
      await expect(into.getByRole('radio', {name: /••5678/})).not.toBeChecked();
      await expect(confirm).toHaveText('Join 3 accounts');
      await entries.nth(0).getByRole('checkbox').click();
      await entries.nth(1).getByRole('checkbox').click();
      await option('Keep apart').click();
      await expect(confirm).toHaveText('Keep all apart');
      await entries.nth(0).getByRole('checkbox').click();
      await option('••1234').click();
      await expect(confirm).toHaveText('Join 2 accounts');
      await confirm.click();
      await expect(dialog.getByRole('alert')).toContainText("Couldn't join the accounts");
      await confirm.click();
      await expect(dialog).toBeHidden();
      const pair = (importedAccountId: string, syncedAccountId: string) => ({
        importedAccountId,
        syncedAccountId,
      });
      const answer = {
        join: [pair(card.id, checking.id), pair(pot.id, checking.id)],
        keepApart: [pair(wallet.id, savings.id), pair(pot.id, savings.id)],
      };
      expect(answers).toEqual([answer, answer]);
      await expect(review).toHaveCount(0);
      await expect(accountRow(page, card.id)).toHaveCount(0);
      await expectAccessible(page);
    });

    test(`with many imported accounts to ask about, keeps the question and its answer in view and scrolls the list, at ${width}px`, async ({
      page,
      browserName,
    }) => {
      await page.setViewportSize({width, height: width > 640 ? 768 : 844});
      const [checking] = MOCK_CONNECTION.bankAccounts;
      const imported = Array.from({length: 12}, (_, index) => ({
        ...CHECKING,
        id: `00000000-0000-4000-8000-0000000005${String(index).padStart(2, '0')}`,
        details: `Example Account ${index + 1}`,
        bankName: 'Mock ASPSP',
      }));
      await mockAccountsApi(page, () => ({
        connections: [MOCK_CONNECTION, importedFiles(imported)],
        imports: [],
        joinCandidates: imported.map(({id}) => ({
          importedAccountId: id,
          syncedAccountId: checking.id,
          syncedConnectionId: MOCK_CONNECTION.id,
          match: 'bank' as const,
          importedTransactionCount: 10,
          importedFrom: '2025-01-01',
          importedThrough: '2025-06-30',
        })),
      }));
      await page.goto('/accounts?result=connected');
      const dialog = page.getByRole('dialog', {name: 'Join accounts you already import?'});
      await expect(dialog.getByTestId('join-pairs').locator(':scope > li')).toHaveCount(12);
      for (const part of [
        dialog.getByRole('heading', {name: 'Join accounts you already import?'}),
        dialog.getByText("Joining can't be undone."),
        dialog.getByRole('button', {name: 'Keep all apart'}),
        dialog.getByRole('button', {name: 'Not now'}),
      ])
        await expect(part).toBeInViewport({ratio: 1});
      const scroll = dialog.getByTestId('join-pairs-scroll');
      const list = width > 640 ? scroll.locator('[data-radix-scroll-area-viewport]') : scroll;
      expect(await list.evaluate((el) => el.scrollHeight > el.clientHeight)).toBe(true);
      await expectListCentred(dialog);
      const box = await boxOf(list);
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      if (width > 640 || browserName !== 'chromium') {
        await page.mouse.move(x, y);
        await page.mouse.wheel(0, 2000);
      } else {
        const touch = await page.context().newCDPSession(page);
        await animationsSettled(dialog);
        await touch.send('Input.dispatchTouchEvent', {type: 'touchStart', touchPoints: [{x, y}]});
        for (let step = 1; step <= 12; step++) {
          await touch.send('Input.dispatchTouchEvent', {
            type: 'touchMove',
            touchPoints: [{x, y: y - (step * box.height * 0.4) / 12}],
          });
          await page.evaluate(() => new Promise(requestAnimationFrame));
        }
        await touch.send('Input.dispatchTouchEvent', {type: 'touchEnd', touchPoints: []});
      }
      await expect.poll(() => list.evaluate((el) => el.scrollTop)).toBeGreaterThan(0);
      expect(await pageScroller(page).evaluate((element) => element.scrollTop)).toBe(0);
      for (const part of [
        dialog.getByRole('heading', {name: 'Join accounts you already import?'}),
        dialog.getByRole('button', {name: 'Keep all apart'}),
      ])
        await expect(part).toBeInViewport({ratio: 1});
    });
  }

  for (const {width, text} of [
    {width: 1280, text: 1},
    {width: 390, text: 1},
    {width: 340, text: 1},
    {width: 320, text: 1.5},
  ]) {
    test(`while the list and then the balance line load at ${width}px${text > 1 ? ' with large text' : ''}, their placeholders are as wide and tall as what replaces them`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      await mockBankRefresh(page);
      const gate = () => {
        let open = () => {};
        const opened = new Promise<void>((resolve) => (open = resolve));
        return {open, opened};
      };
      const connections = gate();
      let listAnswered = false;
      let trendBeforeList = false;
      const trend = gate();
      await page.route(`${API_URL}/bank-connections`, async (route) => {
        await connections.opened;
        listAnswered = true;
        await fulfillJson(route, [MOCK_CONNECTION]);
      });
      await page.route(`${API_URL}/bank-transactions/balance-trend?**`, async (route) => {
        trendBeforeList ||= !listAnswered;
        await trend.opened;
        const lines = balanceTrend(
          MOCK_CONNECTION.bankAccounts.map(({id}, index) => ({
            id,
            start: 1000 * (index + 1),
            step: 40,
          })),
        );
        await fulfillJson(route, {
          ...lines,
          periods: lines.periods.map((period) => ({
            ...period,
            total: period.accounts.reduce((sum, {balance}) => sum + Number(balance), 0).toFixed(2),
          })),
        });
      });
      await page.goto('/accounts');
      try {
        if (text > 1) await page.addStyleTag({content: `html { font-size: ${text * 100}%; }`});
        const total = page.getByTestId('accounts-total');
        const placeholder = page.getByRole('status', {name: 'Loading accounts'});
        await expect(placeholder).toBeVisible();
        await expectNoHorizontalOverflow(page);
        if (text > 1) {
          const larger = await page.addStyleTag({content: 'html { font-size: 200%; }'});
          await expectNoHorizontalOverflow(page);
          await larger.evaluate((style) => (style as Element).remove());
        }
        const [first, second, placeholderRow, shown] = await Promise.all([
          boxOf(total),
          boxOf(placeholder),
          boxOf(placeholder.locator('li').first()),
          boxOf(page.locator('[data-page-scroller]')),
        ]);
        // The bank's rows run past the content to the card's edges, by the page's inset on each side.
        const inset = first.x - shown.x;
        expect({x: second.x, width: second.width}).toEqual({
          x: shown.x,
          width: first.width + 2 * inset,
        });
        const amountEnd = async (row: Locator) => {
          const box = await boxOf(row.locator('div, button').first().locator(':scope > *').last());
          return box.x + box.width;
        };
        const placeholderAmountEnd = await amountEnd(placeholder.locator('li').first());
        const range = total.getByRole('radio', {name: '1 year'});
        await range.focus();

        connections.open();
        const group = page.getByRole('region', {name: 'Mock ASPSP'});
        await expect(group).toBeVisible();
        const firstRow = group.locator('li').first();
        await expect(range).toBeFocused();
        expect(await amountEnd(firstRow)).toBe(placeholderAmountEnd);
        expect(await boxOf(total)).toEqual(first);
        expect(await boxOf(group)).toEqual(second);
        expect(await boxOf(firstRow)).toEqual(placeholderRow);
        await expect(total.locator('[data-slot="plot-placeholder"]')).toBeVisible();

        trend.open();
        await expect(page.getByTestId('balance-change')).toBeVisible();
        expect(trendBeforeList).toBe(false);
        await expect(total.locator('svg.recharts-surface')).toBeVisible();
        expect(await boxOf(total)).toEqual(first);
        expect(await boxOf(group)).toEqual(second);
        expect(await boxOf(firstRow)).toEqual(placeholderRow);
      } finally {
        connections.open();
        trend.open();
      }
    });
  }

  test('says Wisp is not answering, without mentioning sessions, when the first check fails', async ({
    page,
  }) => {
    await page.route('**/accounts/me', (route) => route.abort('failed'));
    await page.goto('/accounts');

    await expect(page.getByRole('heading', {name: "Can't reach Wisp"})).toBeVisible();
    await expect(page.locator('body')).toContainText(
      "Wisp isn't answering right now. Try again in a moment.",
    );
  });

  test('says how long to wait when the first check is rate-limited', async ({page}) => {
    await page.route('**/accounts/me', (route) => fulfillJson(route, {retryAfterSeconds: 30}, 429));
    await page.goto('/accounts');

    await expect(page.getByRole('heading', {level: 1})).toHaveText("Couldn't open Wisp");
    await expect(page.locator('body')).toContainText(
      'Too many requests for now. Try again in about 30 seconds.',
    );
    expect(await countAfterToasts(page, page.getByText(/Too many requests/))).toBe(1);
  });

  test('says an account that is not among the owner’s is not found, and closes back to the list', async ({
    page,
  }) => {
    await mockAccountsApi(page, () => ({connections: [MOCK_CONNECTION]}));
    await page.goto('/accounts/00000000-0000-4000-8000-0000000000ff');
    const panel = page.getByTestId('account-panel');
    await expect(panel.getByRole('heading', {name: 'Account not found'})).toBeVisible();
    await expect(page.getByTestId(/^account-row-/)).toHaveCount(2);
    await panel.getByRole('button', {name: 'Close', exact: true}).click();
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(panel).toHaveCount(0);
  });
});

test.describe('account loading errors', () => {
  test.use({storageState: VERIFIED_USER_AUTH_FILE});

  test('shows a retryable error when accounts cannot load', async ({page}) => {
    let connectionRequests = 0;
    let answerRetry!: () => void;
    const retryHeld = new Promise<void>((resolve) => (answerRetry = resolve));
    await routeBankConnectionsApi(page, async (route) => {
      connectionRequests += 1;
      if (connectionRequests > 1) await retryHeld;
      await fulfillJson(route, {message: 'Service unavailable'}, 503);
    });

    await page.goto('/accounts');

    await expect(page.getByRole('heading', {name: 'Accounts', exact: true})).toBeVisible();
    const alert = page.getByRole('alert');
    await expect(alert.getByRole('heading', {name: "Couldn't load accounts"})).toBeVisible();
    await expect(alert).toContainText('The server had an error.');
    await expect(alert).toContainText(/503 · \d{2}:\d{2}/);
    expect(connectionRequests).toBe(1);

    try {
      await alert.getByRole('button', {name: 'Try again'}).click();
      await expect(page.getByRole('status', {name: 'Loading accounts'})).toBeVisible();
      await expect.poll(() => connectionRequests).toBe(2);
    } finally {
      answerRetry();
    }
    await expect(alert.getByRole('button', {name: 'Try again'})).toBeEnabled();
    await expect(alert).toContainText(/503 · \d{2}:\d{2}/);
  });

  test('loads accounts once when Wisp answers after an unanswered first session check', async ({
    page,
  }) => {
    let connectionRequests = 0;
    await routeBankConnectionsApi(page, async (route) => {
      connectionRequests += 1;
      await fulfillJson(route, {message: 'Service unavailable'}, 503);
    });
    let sessionChecks = 0;
    await page.route('**/accounts/me', (route) =>
      sessionChecks++ === 0 ? route.abort('failed') : route.continue(),
    );

    await page.goto('/accounts');
    await expect(page.getByRole('heading', {name: "Can't reach Wisp"})).toBeVisible();
    // Focus makes Wisp check its connection now instead of on its next timer.
    await page.evaluate(() => window.dispatchEvent(new Event('focus')));

    await expect(page.getByRole('heading', {name: "Couldn't load accounts"})).toBeVisible();
    expect(connectionRequests).toBe(1);
  });
});

test.describe('accounts without any', () => {
  test('shows the ways to add data without accounts', async ({page, freshAccount: _account}) => {
    await page.goto('/accounts');
    await expect(page.getByTestId('app-sidebar')).toBeVisible();

    await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
    await expect(page.getByRole('button', {name: 'Connect a bank'}).first()).toBeVisible();
  });
});

test.describe('an account without bank sync', () => {
  test.use({storageState: {cookies: [], origins: []}, serviceWorkers: 'block'});

  test.beforeEach(async ({page, baseURL}) => {
    await routeMockedBankApp(page, baseURL);
    await mockJson(
      page,
      `${API_URL}/accounts/me`,
      createAccount({name: 'Example User', bankSyncEnabled: false}),
    );
  });

  test('offers only file import on Accounts and in Add data at 320px, and asks nothing of banks', async ({
    page,
  }) => {
    const bankRequests = trackBankRequests(page);
    await page.setViewportSize({width: 320, height: 700});
    await mockAccountsApi(page, () => ({connections: [], imports: []}));
    // The import list is held, so Add data opens before the app knows file import is on.
    let release!: () => void;
    const held = new Promise<void>((resolve) => (release = resolve));
    await page.route(`${API_URL}/bank-imports`, async (route) => {
      await held;
      await route.fallback();
    });

    try {
      await page.goto('/accounts');
      await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
      await expect(
        page.getByText('Import a statement file from your bank to see its accounts here.'),
      ).toBeVisible();
      await expect(page.getByRole('button', {name: 'Import a file'})).toHaveCount(1);
      await expect(page.getByRole('button', {name: /Connect/})).toHaveCount(0);
      await expectNoHorizontalOverflow(page);

      // Add data goes straight to the import, with no way to a bank.
      await page.getByRole('button', {name: 'Add data'}).first().click();
      await expect(
        page
          .getByTestId('add-data-sheet')
          .getByRole('heading', {name: 'Which bank is the file from?'}),
      ).toBeVisible();
    } finally {
      release();
    }
    const sheet = page.getByTestId('add-data-sheet');
    await expect(sheet.getByRole('heading', {name: 'Which bank is the file from?'})).toBeVisible();
    await expect(sheet.getByText(/Connect/)).toHaveCount(0);
    await page.keyboard.press('Escape');
    await expect(sheet).toBeHidden();

    // The bank's answer to a connection started before bank sync was taken away opens nothing.
    await page.goto('/accounts?result=error');
    await expect(page).toHaveURL(/\/accounts$/);
    await expect(page.getByRole('heading', {name: 'No accounts yet'})).toBeVisible();
    await expect(sheet).toBeHidden();
    expect(bankRequests).toEqual([]);
  });

  test('shows a bank left from before as plain accounts, with no access, sync or reconnect state, at 320px', async ({
    page,
  }) => {
    const bankRequests = trackBankRequests(page);
    await page.setViewportSize({width: 320, height: 700});
    // Taking bank sync away ends the bank's access, which the API stores as expired.
    const leftover: BankConnection = {
      ...MOCK_CONNECTION,
      status: 'EXPIRED',
      syncStatus: 'EXPIRED',
      lastSyncedAt: '2025-05-01T10:00:00.000Z',
      lastSuccessfulSyncAt: '2025-05-01T10:00:00.000Z',
      bankAccounts: [CHECKING],
    };
    await mockAccountsApi(page, () => ({connections: [leftover], imports: []}));

    await page.goto('/accounts');
    const row = accountRow(page, CHECKING.id);
    await expect(row).toContainText('Mock ASPSP checking account');
    await expect(row).toContainText('Current account · ••1234');
    await expect(row).toContainText('€1,234.56');
    const freshness = page
      .getByRole('region', {name: 'Mock ASPSP'})
      .getByTestId('account-freshness');
    await expect(freshness).toHaveText('Up to 1 May 2025');
    await expect(freshness).toHaveAttribute('data-tone', 'quiet');
    await expect(page.getByTestId('accounts-attention-count')).toHaveCount(0);
    await expect(page.getByRole('button', {name: /Reconnect/})).toHaveCount(0);
    await expect(page.getByText(/sync|Access/i)).toHaveCount(0);
    await expect(page.getByRole('link', {name: /attention|reconnecting/})).toHaveCount(0);
    await expectNoHorizontalOverflow(page);

    const panel = await openAccount(page, CHECKING.id);
    await expect(panelRow(panel, 'Bank')).toContainText('Mock ASPSP');
    await expect(panelRow(panel, 'Status')).toContainText('Up to 1 May 2025');
    await expect(panel).not.toContainText(/sync|Access|Updated/i);
    await expect(panel.getByRole('button', {name: 'Remove Mock ASPSP'})).toBeVisible();
    await expect(page.getByRole('button', {name: /Reconnect/})).toHaveCount(0);
    await expect(page.getByText(/sync/i)).toHaveCount(0);
    await expectNoHorizontalOverflow(page);
    expect(bankRequests).toEqual([]);
  });
});

/** Requests only an account with bank sync makes: the bank list, connecting and refreshing. */
/** The pairs list sits as far from the dialog's left edge as from its right, scrollbar or not. */
async function expectListCentred(dialog: Locator) {
  const outer = await dialog.boundingBox();
  const list = await dialog.getByTestId('join-pairs').boundingBox();
  if (!outer || !list) throw new Error('The join dialog and its list should both be on screen');
  const left = list.x - outer.x;
  const right = outer.x + outer.width - (list.x + list.width);
  expect(Math.abs(left - right)).toBeLessThanOrEqual(1);
}

const euros = (amount: number) =>
  new Intl.NumberFormat('en-US', {style: 'currency', currency: 'EUR'}).format(amount);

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

async function mockAccountSettings(page: Page, initial: BankConnection[]) {
  let state = initial;
  const updates: unknown[] = [];
  const removals: {path: string; body: unknown}[] = [];
  const failNext = new Set<string>();
  const held = new Map<string, Promise<void>>();
  const holdNext = (method: string) => {
    let release = () => {};
    held.set(method, new Promise((resolve) => (release = resolve)));
    return () => release();
  };
  await page.route(
    (url) =>
      url.origin === API_URL && /^\/bank-connections\/[^/]+\/accounts\/[^/]+$/.test(url.pathname),
    async (route) => {
      const request = route.request();
      const path = new URL(request.url()).pathname;
      const accountId = path.slice(path.lastIndexOf('/') + 1);
      const failing = failNext.delete(request.method());
      const hold = held.get(request.method());
      held.delete(request.method());
      await hold;
      if (request.method() === 'DELETE') {
        removals.push({path, body: request.postDataJSON()});
        if (failing)
          return fulfillJson(route, {statusCode: 500, message: 'Internal server error'}, 500);
        state = state.map((connection) => ({
          ...connection,
          bankAccounts: connection.bankAccounts.filter(({id}) => id !== accountId),
        }));
        return route.fulfill({status: 204, body: ''});
      }
      const body = request.postDataJSON() as UpdateBankAccountRequest;
      updates.push(body);
      if (failing)
        return fulfillJson(route, {statusCode: 500, message: 'Internal server error'}, 500);
      state = state.map((connection) => ({
        ...connection,
        bankAccounts: connection.bankAccounts.map((account) =>
          account.id === accountId
            ? {
                ...account,
                ...(body.alias !== undefined && {alias: body.alias?.trim() || null}),
                ...(body.isHidden !== undefined && {isHidden: body.isHidden}),
                ...(body.bankName !== undefined && {bankName: body.bankName.trim()}),
              }
            : account,
        ),
      }));
      const account = state
        .flatMap(({bankAccounts}) => bankAccounts)
        .find(({id}) => id === accountId);
      return fulfillJson(route, account);
    },
  );
  return {connections: () => state, updates, removals, failNext, holdNext};
}
