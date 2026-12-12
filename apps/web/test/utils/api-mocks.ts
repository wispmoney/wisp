import {Locator, Page, Route, expect} from '@playwright/test';
import {
  type BankBalanceTrend,
  type BankConnection,
  type BankTransactionBreakdown,
  type BankTransactionCashFlow,
  type BankTransactionDayTotals,
  type BankTransactionReviewCounts,
  type BankTransactionSummary,
  type BankTransactionTotals,
  type DataCoverage,
  type MerchantRanking,
  type OneOffPurchases,
  type PeriodSpending,
  REPORTING_CURRENCIES,
  type RecurringChanges,
  type RecurringSeriesLists,
  type RecurringSummary,
  type ReportingCurrency,
  type SpendingPace,
  type StandsOut,
  type TagSpending,
} from '@wisp/contracts';

import {successfulBankRefresh} from '../data/bank-sync-run.data';
import {countAfterToasts} from './toasts';

export function fulfillJson(route: Route, body: unknown, status = 200) {
  return route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
}

/** Answers the app's own requests to `url` with `body`; page loads of the same path still reach the preview server. */
export function mockApi(page: Page, url: string, body: unknown, status = 200) {
  return page.route(url, (route) =>
    ['fetch', 'xhr'].includes(route.request().resourceType())
      ? fulfillJson(route, body, status)
      : route.continue(),
  );
}

/** Sends a navigation on to `location`; WebKit refuses to fulfill a mocked 3xx. */
export function fulfillRedirect(route: Route, location: string) {
  return route.fulfill({
    contentType: 'text/html',
    body: `<script>location.replace(${JSON.stringify(location)})</script>`,
  });
}

export async function failLaterPages(
  page: Page,
  url: string,
  isLater: (params: URLSearchParams) => string | null,
) {
  const state = {failing: true, pages: [] as string[]};
  await page.route(url, (route) => {
    const request = route.request();
    const later = ['fetch', 'xhr'].includes(request.resourceType())
      ? isLater(new URL(request.url()).searchParams)
      : null;
    if (later === null) return route.fallback();
    state.pages.push(later);
    if (state.failing) return fulfillJson(route, {retryAfterSeconds: 30}, 429);
    return route.fallback();
  });
  return state;
}

export async function expectFailedPageRetried(
  scope: Locator,
  rows: Locator,
  later: Awaited<ReturnType<typeof failLaterPages>>,
  {loaded, after}: {loaded: number; after: number},
) {
  await expect(rows).toHaveCount(loaded);
  await scope.getByRole('button', {name: 'Load more'}).click();
  const toast = scope
    .page()
    .locator('[data-sonner-toast]')
    .filter({hasText: "Couldn't load more."});
  await expect(toast).toContainText('Too many requests for now. Try again in about 30 seconds.');
  expect(await countAfterToasts(scope.page(), scope.page().getByText(/Too many requests/))).toBe(1);
  await expect(rows).toHaveCount(loaded);
  await expect(scope.getByRole('button', {name: 'Load more'})).toBeVisible();
  expect(new Set(later.pages).size).toBe(1);

  later.failing = false;
  await toast.getByRole('button', {name: 'Try again'}).click();
  await expect(rows).toHaveCount(after);
  await expect(toast).toHaveCount(0);
  expect(new Set(later.pages).size).toBe(1);
}

export function mockJson(page: Page, url: string, body: unknown, status = 200) {
  return page.route(url, (route) => fulfillJson(route, body, status));
}

/** The API's answer to every import route while the deployment has file import off. */
export const FILE_IMPORT_OFF = {statusCode: 404, message: 'Not Found'};

/** Answers the import list, which is also how Connections learns whether file import is on, as off. */
export function mockFileImportOff(page: Page, apiUrl: string) {
  return mockJson(page, `${apiUrl}/bank-imports`, FILE_IMPORT_OFF, 404);
}

export function mockBankRefresh(page: Page) {
  return mockJson(page, '**/bank-connections/*/refresh', successfulBankRefresh);
}

/**
 * Intercepts the API's `GET /bank-connections` request. Navigations to the old `/bank-connections`
 * page address share the URL pattern, so they are passed through.
 */
export function routeBankConnectionsApi(page: Page, handler: (route: Route) => Promise<void>) {
  return page.route('**/bank-connections', async (route) => {
    if (route.request().resourceType() === 'document') {
      await route.continue();
      return;
    }
    await handler(route);
  });
}

export async function mockBankConnections(
  page: Page,
  connections: BankConnection[] | (() => BankConnection[]),
) {
  // Accounts asks which imported accounts may be one of these banks' accounts: none, unless a spec says so.
  await page.route('**/bank-connections/join-candidates', (route) => fulfillJson(route, []));
  return routeBankConnectionsApi(page, (route) =>
    fulfillJson(route, typeof connections === 'function' ? connections() : connections),
  );
}

export function transformBankConnections(
  page: Page,
  transform: (connections: BankConnection[]) => unknown,
) {
  return routeBankConnectionsApi(page, async (route) => {
    const response = await route.fetch();
    const connections = (await response.json()) as BankConnection[];
    await route.fulfill({response, json: transform(connections)});
  });
}

export const EMPTY_REVIEW_COUNTS: BankTransactionReviewCounts = {
  needsReview: 0,
  categorizationFailed: 0,
  categorizing: 0,
  missingBaseAmount: 0,
  uncategorized: 0,
  waiting: 0,
  waitingUntil: null,
  waitingLast: null,
};

export const SETTLED_REPORTING_CURRENCY: ReportingCurrency = {
  currency: 'EUR',
  confirmed: true,
  setupRequired: false,
  currencyUnavailable: false,
  suggestion: null,
  connectedCurrencies: ['EUR'],
  options: ['EUR', ...REPORTING_CURRENCIES.filter((code) => code !== 'EUR')],
  recalculating: false,
};

/**
 * Answers Home's requests, the Transactions page's totals and day totals, and the navigation's review counts,
 * with empty data. Home requests its history while the connections load, so a fully mocked spec that opens Home
 * without banks still sends them.
 */
export async function mockEmptyHome(page: Page) {
  // Registered by the fully mocked fixture before each spec's more specific routes.
  await mockJson(page, '**/reporting-currency', SETTLED_REPORTING_CURRENCY);
  await mockJson(page, '**/bank-transactions/*/recurring?**', null);
  const interval = (route: Route) =>
    new URL(route.request().url()).searchParams.get(
      'interval',
    ) as BankTransactionCashFlow['interval'];
  await page.route('**/bank-transactions/cash-flow?**', (route) =>
    fulfillJson(route, {
      baseCurrency: null,
      interval: interval(route),
      periods: [],
    } satisfies BankTransactionCashFlow),
  );
  await page.route('**/bank-transactions/balance-trend?**', (route) =>
    fulfillJson(route, {
      baseCurrency: null,
      interval: interval(route),
      periods: [],
    } satisfies BankBalanceTrend),
  );
  await page.route('**/bank-transactions/breakdown?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    return fulfillJson(route, {
      baseCurrency: null,
      interval: params.get('interval') as BankTransactionBreakdown['interval'],
      by: params.get('by') as BankTransactionBreakdown['by'],
      periods: [],
    } satisfies BankTransactionBreakdown);
  });
  await mockJson(page, '**/bank-transactions/review-counts', EMPTY_REVIEW_COUNTS);
  await page.route('**/tags/spending?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const start = params.get('period') ?? '';
    return fulfillJson(route, {
      baseCurrency: 'EUR',
      interval: params.get('interval') as TagSpending['interval'],
      start,
      end: start,
      through: null,
      tags: [],
    } satisfies TagSpending);
  });
  await mockJson(page, '**/bank-transactions/totals?**', {
    baseCurrency: null,
    spending: '0.00',
    income: '0.00',
    net: '0.00',
    count: 0,
    excluded: {missingBaseAmount: 0},
  } satisfies BankTransactionTotals);
  await mockJson(page, '**/bank-transactions/day-totals?**', {
    baseCurrency: null,
    days: [],
  } satisfies BankTransactionDayTotals);
  await page.route('**/bank-transactions/period-spending?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const start = params.get('period') ?? '';
    return fulfillJson(route, {
      baseCurrency: null,
      interval: params.get('interval') as PeriodSpending['interval'],
      start,
      end: start,
      through: null,
      firstDate: null,
      lastCoveredDay: null,
      comparisons: {usual: null, previous: null, lastYear: null},
      total: {spending: '0.00', usual: null, previous: null, lastYear: null},
      categories: [],
    } satisfies PeriodSpending);
  });
  await page.route('**/bank-transactions/one-off-purchases?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const start = params.get('period') ?? '';
    return fulfillJson(route, {
      baseCurrency: 'EUR',
      interval: params.get('interval') as OneOffPurchases['interval'],
      start,
      end: start,
      through: start,
      purchases: [],
    } satisfies OneOffPurchases);
  });
  await page.route('**/recurring-series/changes?**', (route) =>
    fulfillJson(route, {
      month: new URL(route.request().url()).searchParams.get('month') ?? '',
      changes: [],
    } satisfies RecurringChanges),
  );
  await page.route('**/bank-transactions/spending-pace?**', (route) => {
    const asOf = new URL(route.request().url()).searchParams.get('asOf') ?? '';
    return fulfillJson(route, {
      baseCurrency: null,
      month: asOf.slice(0, 7),
      daysInMonth: 30,
      lastCoveredDay: null,
      daily: [],
      uncovered: [],
      spending: '0.00',
      income: '0.00',
      usual: null,
    } satisfies SpendingPace);
  });
  await page.route('**/bank-transactions/stands-out?**', (route) => {
    const asOf = new URL(route.request().url()).searchParams.get('asOf') ?? '';
    return fulfillJson(route, {
      baseCurrency: null,
      month: asOf.slice(0, 7),
      items: [],
    } satisfies StandsOut);
  });
  await page.route('**/bank-connections/coverage?**', (route) => {
    const asOf = new URL(route.request().url()).searchParams.get('asOf') ?? '';
    return fulfillJson(route, {
      from: asOf,
      to: asOf,
      lastCoveredDay: null,
      accounts: [],
    } satisfies DataCoverage);
  });
  await page.route('**/bank-transactions/summary?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const month = params.get('month') ?? '';
    return fulfillJson(route, {
      month,
      through: params.get('asOf') ?? '',
      daysInMonth: 30,
      baseCurrency: null,
      totals: {spending: '0.00', income: '0.00', net: '0.00', ownTransfers: '0.00'},
      excluded: {missingBaseAmount: 0},
      daily: [],
      baseline: {
        months: [],
        daily: [],
        spendingByThrough: null,
        spendingRangeByThrough: null,
        incomeByThrough: null,
      },
      categories: [],
    } satisfies BankTransactionSummary);
  });
  await mockJson(page, '**/recurring-series/summary?**', {
    expenseMonthlyTotal: '0.00',
    incomeMonthlyTotal: '0.00',
    upcoming: [],
    flagged: [],
    expenseUnconvertedCount: 0,
    incomeUnconvertedCount: 0,
    baseCurrency: null,
    expenseThisMonth: {month: '', paid: '0.00', remaining: '0.00'},
    incomeThisMonth: {month: '', paid: '0.00', remaining: '0.00'},
  } satisfies RecurringSummary);
  await mockEmptyRecurringLists(page);
  await page.route('**/bank-transactions?**', (route) =>
    ['fetch', 'xhr'].includes(route.request().resourceType())
      ? fulfillJson(route, {transactions: [], total: 0})
      : route.continue(),
  );
  await mockMerchantRanking(page);
}

export function mockEmptyRecurringLists(page: Page) {
  const empty = {
    series: [],
    monthlyTotal: '0.00',
    unconvertedCount: 0,
    thisMonth: {month: '', paid: '0.00', remaining: '0.00'},
    nextMonth: {month: '', remaining: '0.00'},
    baseCurrency: null,
  };
  return mockJson(page, '**/recurring-series?**', {
    expenses: empty,
    income: empty,
  } satisfies RecurringSeriesLists);
}

export function mockMerchantRanking(page: Page) {
  return page.route('**/merchants/ranking?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    return fulfillJson(route, {
      baseCurrency: null,
      interval: params.get('interval') as MerchantRanking['interval'],
      start: params.get('period') ?? '',
      end: params.get('period') ?? '',
      through: params.get('period') ?? '',
      comparedPeriods: {usual: null, previous: null, lastYear: null},
      spending: '0.00',
      merchants: [],
      total: 0,
    } satisfies MerchantRanking);
  });
}
