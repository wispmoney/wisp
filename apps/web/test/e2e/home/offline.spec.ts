import type {BrowserContext, Page} from '@playwright/test';
import type {
  BankConnectionAspsp,
  BankLogo,
  BankTransactionsResponse,
  ScopedOneOffPurchases,
  TestBankDataRequest,
  TestBankDataResponse,
} from '@wisp/contracts';

import {HOME_NOW, homeBankData, paid, toCategorize} from '../../data/home-bank-data.data';
import {
  API_URL,
  accountsPage,
  expect,
  home,
  settingsDialog,
  sidebar,
  test,
  transactionList,
} from '../../fixtures';
import {fulfillJson, mockApi, worstCaseReply} from '../../utils/api-mocks';
import {skipClock} from '../../utils/clock';
import {spentFigure} from '../../utils/insights';
import {boxOf} from '../../utils/layout';

type BankData = (request: TestBankDataRequest) => Promise<TestBankDataResponse>;

const CACHE_KEY = 'wisp-offline-cache';
const PADDING = {padding: 'x'.repeat(700_000)};
const EXAMPLE_BANK_LOGO = `/bank-connections/aspsps/logos/NL/${Buffer.from('Example Bank').toString('base64url')}`;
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
const paceFigure = (page: Page) => home(page).pace.getByText('€1,200', {exact: true});
const reviewBadge = (page: Page, count: number) =>
  page.getByRole('link', {name: `Transactions, ${count} uncategorized`}).first();
const purchases = (page: Page) =>
  page.getByRole('region', {name: 'One-off purchases'}).getByRole('listitem');
const phoneHeader = (page: Page) => page.locator('header').filter({visible: true});
const LOGO_URL = `data:image/svg+xml,${encodeURIComponent(
  '<svg xmlns="http://www.w3.org/2000/svg" width="8" height="8"><rect width="8" height="8" fill="#2563eb"/></svg>',
)}`;
const bankLogo = (page: Page) => page.getByRole('main').locator(`img[src="${LOGO_URL}"]`).first();

const withPurchases = () => {
  const data = homeBankData();
  data.accounts[0].transactions!.push(
    paid('2026-07-14', '-900.00', 'Example Furniture', 'SHOPPING'),
    paid('2026-08-14', '-1100.00', 'Example Laptop', 'SHOPPING'),
    paid('2026-09-14', '-1300.00', 'Example Sofa', 'SHOPPING'),
  );
  return data;
};

async function mockBankLogos(page: Page) {
  await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', [
    {name: 'Example Bank', country: 'NL', logoUrl: LOGO_URL},
    {name: 'Other Bank', country: 'FI', logoUrl: LOGO_URL},
  ]);
  await mockApi<BankLogo>(page, `**${EXAMPLE_BANK_LOGO}`, {url: LOGO_URL});
}

async function openSavedHome(page: Page) {
  await page.goto('/insights?period=2026-09');
  await expect(purchases(page)).toContainText('Example Sofa');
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
  test.use({timezoneId: 'Europe/Amsterdam'});

  async function openSavedHomeOffline(page: Page, context: BrowserContext, bankData: BankData) {
    await bankData(withPurchases());
    await page.clock.install({time: HOME_NOW});
    await openSavedHome(page);
    await expect
      .poll(async () => {
        await page.clock.runFor(1100);
        return (await readCache(page))?.clientState.queries.some(
          ({queryKey}) =>
            queryKey[1] === 'period-spending' && String(queryKey[3]).startsWith('2026-09'),
        );
      })
      .toBe(true);
    await context.setOffline(true);
  }

  test('saves the bank logos Home showed and the latest transactions, and reopens Home offline with when it was saved', async ({
    page,
    context,
    bankData,
  }) => {
    await bankData(withPurchases());
    await page.clock.install({time: HOME_NOW});
    await mockBankLogos(page);
    await openSavedHome(page);
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts', exact: true})
      .click();
    await expect(bankLogo(page)).toBeVisible();
    await page.goBack();
    await expect(paceFigure(page)).toBeVisible();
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
      .toEqual({
        'NL:example bank': {
          logo: {metadataUrl: EXAMPLE_BANK_LOGO},
        },
      });
    await expect
      .poll(async () => (await savedQueries()).some((query) => query.queryKey[0] === 'bank-logo'))
      .toBe(true);
    expect(JSON.stringify(await savedQueries())).not.toContain('Other Bank');
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts', exact: true})
      .click();
    await skipClock(page, '02:00:00');
    await reviewBadge(page, 3).click();
    await expect(page).toHaveURL(/\/transactions/);
    await expect
      .poll(async () =>
        (await savedQueries()).some(
          (query) =>
            query.queryKey[0] === 'bank-transactions' &&
            query.state.dataUpdatedAt >= HOME_NOW.getTime() + 2 * 60 * 60_000,
        ),
      )
      .toBe(true);
    await context.setOffline(true);
    await page.goto('/');
    await expect(offlineStatus(page)).toContainText('updated 13:00');
    await expect(paceFigure(page)).toBeVisible();
    await expect(reviewBadge(page, 3)).toBeVisible();
  });

  test('offline, Insights steps between the saved months', async ({page, context, bankData}) => {
    await openSavedHomeOffline(page, context, bankData);
    await page.goto('/insights?period=2026-09');
    await expect(purchases(page)).toContainText('Example Sofa');
    await page.getByRole('button', {name: 'Previous month'}).click();
    await expect(page).toHaveURL('/insights?period=2026-08');
    await expect(spentFigure(page, 'August 2026')).toHaveText('Spent');
    await expect(page.getByText('Example Sofa')).toHaveCount(0);
    await page.getByRole('button', {name: 'Next month'}).click();
    await expect(spentFigure(page, 'September 2026')).toContainText('Spent€3,305');
    await expect(purchases(page)).toContainText('Example Sofa');
  });

  test('offline, a phone header says Offline beside its title, as a word at 390px and on Home and as an icon at 320px', async ({
    page,
    context,
    bankData,
  }) => {
    await openSavedHomeOffline(page, context, bankData);
    await page.goto('/insights/categories/HOUSING_AND_UTILITIES');
    await page.setViewportSize({width: 390, height: 844});
    await expect(phoneHeader(page).getByRole('link', {name: 'Back to Insights'})).toBeVisible();
    const phoneOffline = phoneHeader(page)
      .getByRole('status')
      .filter({hasText: /^Offline/});
    await expect(phoneOffline).toBeVisible();
    const title = phoneHeader(page).getByRole('heading', {name: 'Housing and utilities'});
    const wide = await boxOf(title);
    const labelled = await boxOf(phoneOffline);
    expect(labelled.width).toBeGreaterThan(40);
    expect(wide.x + wide.width).toBeLessThanOrEqual(labelled.x);
    await page.setViewportSize({width: 320, height: 640});
    const narrow = await boxOf(title);
    const icon = await boxOf(phoneOffline);
    expect(icon.width).toBeLessThan(20);
    expect(narrow.x + narrow.width).toBeLessThanOrEqual(icon.x);
    await page.goto('/');
    const greeting = await boxOf(phoneHeader(page).getByRole('heading', {level: 1}));
    const word = await boxOf(phoneOffline);
    expect(word.width).toBeGreaterThan(40);
    expect(word.width).toBeLessThan(80);
    expect(greeting.x + greeting.width).toBeLessThanOrEqual(word.x);
    expect(word.x + word.width).toBeLessThanOrEqual(320);
  });

  test('offline, Accounts shows the saved bank logo, and reconnecting refreshes the review count', async ({
    page,
    context,
    bankData,
  }) => {
    await bankData(withPurchases());
    await page.clock.install({time: HOME_NOW});
    await mockBankLogos(page);
    await openSavedHome(page);
    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts', exact: true})
      .click();
    await expect(bankLogo(page)).toBeVisible();
    await page.goBack();
    await expect(paceFigure(page)).toBeVisible();
    await expect
      .poll(async () => {
        await page.clock.runFor(1100);
        return (await readCache(page))?.clientState.queries.some(
          (query) => query.queryKey[0] === 'bank-logo',
        );
      })
      .toBe(true);
    await context.setOffline(true);
    await page.goto('/');
    await expect(paceFigure(page)).toBeVisible();

    await page
      .getByRole('navigation', {name: 'Primary'})
      .getByRole('link', {name: 'Accounts', exact: true})
      .click();
    await expect(bankLogo(page)).toBeVisible();
    await page.goBack();
    await expect(paceFigure(page)).toBeVisible();

    await bankData({
      accounts: [{transactions: [toCategorize('2026-11-04', '-6.00', 'Example Kiosk')]}],
    });
    await context.setOffline(false);
    await page.clock.resume();
    await expect(offlineStatus(page)).not.toBeVisible({timeout: 15000});
    await expect(reviewBadge(page, 4)).toBeVisible();
  });

  test('shares the recent-data budget with transaction views on every page', async ({
    page,
    bankData,
  }) => {
    test.setTimeout(30000);
    await bankData(withPurchases());
    await page.clock.install({time: HOME_NOW});
    await mockBankLogos(page);
    for (const url of [
      `${API_URL}/bank-transactions?**`,
      '**/bank-transactions/one-off-purchases?**',
    ])
      await worstCaseReply(page, url, async (route) => {
        const response = await route.fetch();
        const body = (await response.json()) as BankTransactionsResponse | ScopedOneOffPurchases;
        await fulfillJson<BankTransactionsResponse | ScopedOneOffPurchases>(
          route,
          {...body, ...PADDING},
          response,
        );
      });
    await page.goto('/insights?period=2026-07');
    await expect(purchases(page)).toContainText('Example Furniture');
    for (const [month, bought] of [
      ['2026-08', 'Example Laptop'],
      ['2026-09', 'Example Sofa'],
    ]) {
      await page.getByRole('button', {name: 'Next month'}).click();
      await expect(page).toHaveURL(`/insights?period=${month}`);
      await expect(purchases(page)).toContainText(bought);
      await page.clock.runFor(1100);
    }
    const savedMonths = async () =>
      (await readCache(page))?.clientState.queries
        .filter((query) => query.queryKey[1] === 'one-off-purchases')
        .map((query) => String(query.queryKey[3]).slice(0, 7))
        .sort();
    await expect.poll(savedMonths).toEqual(['2026-07', '2026-08', '2026-09']);
    await page
      .getByRole('link', {name: /^Transactions/})
      .first()
      .click();
    await expect(transactionList(page).rows.first()).toBeVisible();
    await page.clock.runFor(1100);
    await expect.poll(savedMonths).toEqual(['2026-08', '2026-09']);
    await page.getByRole('link', {name: 'Accounts', exact: true}).first().click();
    await expect(accountsPage(page).bank('Example Bank')).toBeVisible();
    await page.clock.runFor(1100);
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
  bankData,
}) => {
  await bankData(withPurchases());
  await page.clock.install({time: HOME_NOW});
  await mockBankLogos(page);
  await openSavedHome(page);
  await expect(sidebar(page).navigation).toBeVisible();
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
  await settingsDialog(page).logOut();
  await expect(page).toHaveURL(/\/login$/);
  await page.clock.runFor(1100);
  expect(await readCache(page)).toBe(null);
  expect(await rowCounts()).toEqual([]);
  await context.setOffline(true);
  await page.goto('/insights?period=2026-09');
  await expect(page.getByRole('heading', {name: "Can't reach Wisp"})).toBeVisible();
  await expect(spentFigure(page, 'September 2026')).toHaveCount(0);
});
