import type {Page} from '@playwright/test';
import type {BankConnection, RecurringChanges} from '@wisp/contracts';

import {VERIFIED_USER_AUTH_FILE} from '../../constants/auth.constants';
import {MOCK_CONNECTION} from '../../data/bank-connection.data';
import {
  HOME_NOW,
  HOME_REVIEW_COUNTS,
  mockHomeHistory,
  monthTransactions,
  oneOffPurchase,
} from '../../data/home-history.data';
import {API_URL, expect, test} from '../../fixtures';
import {
  SETTLED_REPORTING_CURRENCY,
  fulfillJson,
  mockBankConnections,
  mockJson,
} from '../../utils/api-mocks';
import {boxOf} from '../../utils/layout';

const CACHE_KEY = 'wisp-offline-cache';
type SavedCache = {
  timestamp: number;
  clientState: {queries: {queryKey: unknown[]; state: {dataUpdatedAt: number; data: unknown}}[]};
};
const readCache = (page: Page) =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? 'null') as SavedCache | null,
    CACHE_KEY,
  );

const offlineStatus = (page: Page) => page.getByRole('status').filter({hasText: /^Offline/});
const paceFigure = (page: Page) =>
  page.getByRole('region', {name: 'This month', exact: true}).getByTestId('pace-figure');
const reviewBadge = (page: Page, count: number) =>
  page.getByRole('link', {name: `Transactions, ${count} uncategorized`}).first();
const spent = (page: Page) => page.getByTestId('spending-figure');
const purchases = (page: Page) =>
  page.getByRole('region', {name: 'One-off purchases'}).getByRole('listitem');
const connection: BankConnection = {
  id: '00000000-0000-4000-8000-000000000001',
  provider: 'ENABLE_BANKING',
  aspspName: 'Example Bank',
  aspspCountry: 'NL',
  logo: {metadataUrl: '/bank-connections/aspsps/logos/NL/Example%20Bank'},
  status: 'AUTHORIZED',
  consentValidUntil: '2027-01-01T00:00:00Z',
  lastSyncedAt: '2026-09-30T00:00:00Z',
  lastSuccessfulSyncAt: '2026-09-30T00:00:00Z',
  createdAt: '2026-01-01T00:00:00.000Z',
  lastSyncError: null,
  nextSyncAt: null,
  syncStatus: 'SUCCEEDED',
  baseCurrency: 'EUR',
  bankAccounts: [MOCK_CONNECTION.bankAccounts[0]],
};
const LOGO_URL = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#2563eb"/></svg>',
)}`;

async function mockHome(page: Page, padding = 0) {
  const state = {refreshed: false};
  await page.clock.install({time: HOME_NOW});
  await mockBankConnections(page, () => [connection]);
  await mockJson(page, '**/bank-connections/aspsps', [
    {name: 'Example Bank', country: 'NL', logoUrl: LOGO_URL},
    {name: 'Other Bank', country: 'FI', logoUrl: LOGO_URL},
  ]);
  await mockJson(page, '**/bank-connections/aspsps/logos/NL/Example%20Bank', {
    url: LOGO_URL,
  });
  await mockHomeHistory(page);
  await mockJson(page, '**/reporting-currency', SETTLED_REPORTING_CURRENCY);
  await page.route('**/bank-transactions/review-counts', (route) =>
    fulfillJson(route, {
      ...HOME_REVIEW_COUNTS,
      needsReview: state.refreshed ? 3 : 2,
      uncategorized: state.refreshed ? 4 : 3,
    }),
  );
  await page.route('**/bank-transactions/one-off-purchases?**', (route) => {
    const query = new URL(route.request().url()).searchParams;
    const start = query.get('period')!;
    return fulfillJson(route, {
      ...{baseCurrency: 'EUR', interval: query.get('interval'), start, end: start, through: start},
      purchases: [oneOffPurchase('a1', {date: start, displayDescription: `Bought ${start}`})],
      padding: 'x'.repeat(padding),
    });
  });
  await page.route('**/recurring-series/changes?**', (route) =>
    fulfillJson(route, {
      month: new URL(route.request().url()).searchParams.get('month')!,
      changes: [],
    } satisfies RecurringChanges),
  );
  await page.route(`${API_URL}/bank-transactions?**`, (route) => {
    const from = new URL(route.request().url()).searchParams.get('filter[date][from]');
    return fulfillJson(route, {
      ...(from ? monthTransactions(from.slice(0, 7), 3) : {transactions: [], total: 0}),
      padding: 'x'.repeat(padding),
    });
  });
  return state;
}

async function openSavedHome(page: Page) {
  await page.goto('/insights?period=2026-09');
  await expect(purchases(page)).toContainText('Bought 2026-09-01');
  await page
    .getByRole('navigation', {name: 'Primary'})
    .getByRole('link', {name: 'Home', exact: true})
    .click();
  await expect(reviewBadge(page, 3)).toBeVisible();
  await expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);
  await page.clock.runFor(1100);
  await expect.poll(() => readCache(page)).not.toBe(null);
}

test.describe('saved Home', () => {
  test.use({storageState: VERIFIED_USER_AUTH_FILE, timezoneId: 'Europe/Amsterdam'});

  test('reopens Home, its months and review counts offline and refreshes them on reconnect', async ({
    page,
    context,
  }) => {
    test.setTimeout(30000);
    const state = await mockHome(page);
    await openSavedHome(page);
    // Accounts shows the bank's logo; only the connected banks' logos are saved, not the provider's
    // whole bank list.
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts', exact: true})
      .click();
    await expect(
      page.getByTestId('account-bank-logo').first().locator('img:visible'),
    ).toHaveAttribute('src', LOGO_URL);
    await page.goBack();
    await expect(paceFigure(page)).toHaveText('€1,200');
    const savedQueries = async () => {
      await page.clock.runFor(1100);
      return (await readCache(page))?.clientState.queries ?? [];
    };
    await expect
      .poll(
        async () =>
          (await savedQueries()).find((query) => query.queryKey[0] === 'connected-bank-logos')
            ?.state.data,
      )
      .toEqual({'NL:example bank': {logo: connection.logo}});
    await expect
      .poll(async () => (await savedQueries()).some((query) => query.queryKey[0] === 'bank-logo'))
      .toBe(true);
    expect(JSON.stringify(await savedQueries())).not.toContain('Other Bank');
    await context.setOffline(true);
    await page.reload();
    await expect(offlineStatus(page)).toBeVisible();
    await expect(paceFigure(page)).toHaveText('€1,200');
    await expect(reviewBadge(page, 3)).toBeVisible();

    // A saved month reopens; one that was never loaded must not show another month's figures.
    await page.goto('/insights?period=2026-09');
    await expect(purchases(page)).toContainText('Bought 2026-09-01');
    await page.getByRole('button', {name: 'Previous month'}).click();
    await expect(page).toHaveURL('/insights?period=2026-08');
    await expect(spent(page)).toHaveText('Spent');
    await expect(page.getByText('Bought 2026-09-01')).toHaveCount(0);
    await page.getByRole('button', {name: 'Next month'}).click();
    await expect(spent(page)).toContainText('Spent€2,000');
    await expect(purchases(page)).toContainText('Bought 2026-09-01');
    await page.goto('/insights/categories/HOUSING_AND_UTILITIES');
    const viewport = page.viewportSize()!;
    await page.setViewportSize({width: 390, height: 844});
    const phoneHeader = page.getByTestId('app-phone-header');
    await expect(phoneHeader.getByRole('link', {name: 'Back to Insights'})).toBeVisible();
    const phoneOffline = phoneHeader.getByRole('status').filter({hasText: /^Offline/});
    await expect(phoneOffline).toBeVisible();
    // The icon alone is 14px wide; the word makes it wider.
    const title = phoneHeader.getByRole('heading', {name: 'Housing and utilities'});
    const wide = await boxOf(title);
    const labelled = await boxOf(phoneOffline);
    expect(labelled.width).toBeGreaterThan(40);
    expect(wide.x + wide.width).toBeLessThanOrEqual(labelled.x);
    await page.setViewportSize({width: 320, height: 640});
    const narrow = await boxOf(title);
    const icon = await boxOf(phoneOffline);
    expect(icon.width).toBeLessThan(20);
    expect(narrow.x + narrow.width).toBeLessThanOrEqual(icon.x);
    // Home's title row has room for the word after its buttons, without the time.
    await page.goto('/');
    const greeting = await boxOf(phoneHeader.getByRole('heading', {level: 1}));
    const word = await boxOf(phoneOffline);
    expect(word.width).toBeGreaterThan(40);
    expect(word.width).toBeLessThan(80);
    expect(greeting.x + greeting.width).toBeLessThanOrEqual(word.x);
    expect(word.x + word.width).toBeLessThanOrEqual(320);
    await page.setViewportSize(viewport);
    await page.goto('/');
    await expect(paceFigure(page)).toHaveText('€1,200');

    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts', exact: true})
      .click();
    await expect(
      page.getByTestId('account-bank-logo').first().locator('img:visible'),
    ).toHaveAttribute('src', LOGO_URL);
    await page.goBack();
    await expect(paceFigure(page)).toHaveText('€1,200');

    state.refreshed = true;
    await context.setOffline(false);
    await page.clock.resume();
    await expect(offlineStatus(page)).not.toBeVisible({timeout: 15000});
    await expect(reviewBadge(page, 4)).toBeVisible();
  });

  test('shares the recent-data budget with transaction views on every page', async ({page}) => {
    test.setTimeout(30000);
    await mockHome(page, 700_000);
    await page.goto('/insights?period=2026-07');
    await expect(purchases(page)).toContainText('Bought 2026-07-01');
    for (const month of ['2026-08', '2026-09']) {
      await page.getByRole('button', {name: 'Next month'}).click();
      await expect(page).toHaveURL(`/insights?period=${month}`);
      await expect(purchases(page)).toContainText(`Bought ${month}-01`);
      await page.clock.runFor(1100);
    }
    const savedMonths = async () =>
      (await readCache(page))?.clientState.queries
        .filter((query) => query.queryKey[1] === 'one-off-purchases')
        .map((query) => String(query.queryKey[3]).slice(0, 7))
        .sort();
    // On-screen September is exempt; both earlier months fit the shared budget.
    await expect.poll(savedMonths).toEqual(['2026-07', '2026-08', '2026-09']);
    await page
      .getByRole('link', {name: /^Transactions/})
      .first()
      .click();
    await expect(page.getByRole('heading', {name: 'No transactions yet'})).toBeVisible();
    await page.clock.runFor(1100);
    await expect.poll(savedMonths).toEqual(['2026-08', '2026-09']);
    await page.getByRole('link', {name: 'Accounts', exact: true}).first().click();
    await expect(page.locator('[data-testid^="bank-group-"]').first()).toBeVisible();
    await page.clock.runFor(1100);
    // Inactive transactions share one budget rather than each view getting its own.
    await expect.poll(savedMonths).toEqual(['2026-09']);
    const queries = (await readCache(page))!.clientState.queries;
    expect(queries.some((query) => query.queryKey[0] === 'currentAccount')).toBe(true);
    expect(
      queries.some(
        (query) =>
          query.queryKey[0] === 'bank-dashboard' && query.queryKey[1] !== 'one-off-purchases',
      ),
    ).toBe(true);
  });
});

test('logout removes saved Home data and prevents an offline reload from reopening it', async ({
  page,
  context,
  freshAccount: _account,
  homePage,
}) => {
  await mockHome(page);
  await openSavedHome(page);
  await expect(homePage.sidebar).toBeVisible();
  // How many rows each section held, which sizes the next visit's placeholders: numbers only.
  const rowCounts = (): Promise<unknown[]> =>
    page.evaluate(() =>
      Object.values(
        JSON.parse(localStorage.getItem('wisp-known-sizes') ?? '{}') as Record<string, unknown>,
      ),
    );
  await expect.poll(async () => (await rowCounts()).length).toBeGreaterThan(0);
  expect((await rowCounts()).every((count) => Number.isSafeInteger(count))).toBe(true);
  await expect
    .poll(async () =>
      (await readCache(page))?.clientState.queries.some(
        (query) => query.queryKey[0] === 'bank-dashboard',
      ),
    )
    .toBe(true);
  await homePage.logOut();
  await expect(page).toHaveURL(/\/login$/);
  await page.clock.runFor(1100);
  expect(await readCache(page)).toBe(null);
  expect(await rowCounts()).toEqual([]);
  await context.setOffline(true);
  await page.goto('/insights?period=2026-09');
  await expect(page.getByRole('heading', {name: "Can't reach Wisp"})).toBeVisible();
  await expect(spent(page)).toHaveCount(0);
});
