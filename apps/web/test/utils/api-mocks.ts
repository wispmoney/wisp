import {type BrowserContext, Locator, Page, type Request, Route, expect} from '@playwright/test';
import {
  type BankBalanceTrend,
  type BankConnection,
  type BankSyncRun,
  type BankTransactionBreakdown,
  type BankTransactionCashFlow,
  type BankTransactionDayTotals,
  type BankTransactionReviewCounts,
  type BankTransactionTotals,
  type DataCoverage,
  type MerchantRanking,
  type OneOffPurchases,
  type PeriodSpending,
  REPORTING_CURRENCIES,
  type RecurringChanges,
  type RecurringSeriesLists,
  type ReportingCurrency,
  type SpendingPace,
  type StandsOut,
  type TagSpending,
} from '@wisp/contracts';

import {successfulBankRefresh} from '../data/bank-sync-run.data';
import {countAfterToasts, toasts} from './toasts';

export type MockScope = Page | BrowserContext;
export type MockUrl = Parameters<Page['route']>[0];
/** Which requests a mock answers: one method, those `when` accepts, and only the first `times`. The rest reach the API. */
export type MockMatch = {method?: string; when?: (request: Request) => boolean; times?: number};

function routeMatching(
  scope: MockScope,
  url: MockUrl,
  {method, when, times = Infinity}: MockMatch,
  handler: (route: Route) => unknown,
) {
  let left = times;
  return scope.route(url, async (route) => {
    const request = route.request();
    if ((method && request.method() !== method) || (when && !when(request)) || left <= 0)
      return route.fallback();
    left--;
    await handler(route);
  });
}

/** An error reply, 5xx unless a status says otherwise, that the API gives only under conditions a test can't set up. */
export function errorReply(
  scope: MockScope,
  url: MockUrl,
  {status = 500, body, ...match}: MockMatch & {status?: number; body?: unknown} = {},
) {
  return routeMatching(scope, url, match, (route) =>
    body === undefined ? route.fulfill({status}) : fulfillJson(route, body, status),
  );
}

/** A 429 the API's rate limits give only after more requests than a test makes. */
export function rateLimited(
  scope: MockScope,
  url: MockUrl,
  {
    body = {retryAfterSeconds: 30},
    headers,
    ...match
  }: MockMatch & {body?: unknown; headers?: Record<string, string>} = {},
) {
  return routeMatching(scope, url, match, (route) =>
    route.fulfill({
      status: 429,
      headers,
      contentType: 'application/json',
      body: JSON.stringify(body),
    }),
  );
}

/** Requests that never reach Wisp, as when the connection drops. */
export function loseConnection(
  scope: MockScope,
  url: MockUrl,
  {error = 'failed', ...match}: MockMatch & {error?: 'failed' | 'internetdisconnected'} = {},
) {
  return routeMatching(scope, url, match, (route) => route.abort(error));
}

/** A script or style file of the app that fails to load, as after a deploy replaced it. */
export function failChunkLoad(
  scope: MockScope,
  url: MockUrl,
  {status = 404, ...match}: MockMatch & {status?: number} = {},
) {
  return routeMatching(scope, url, match, (route) => route.fulfill({status, body: ''}));
}

/** Replies that take `ms` longer than the API needs. */
export function slowReplies(scope: MockScope, url: MockUrl, ms: number, match: MockMatch = {}) {
  return routeMatching(scope, url, match, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.fallback();
  });
}

/**
 * Holds each matching request until the returned release is called, then lets the API answer, or answers it with `then`.
 * With `serverFirst` the API handles the request at once and only its reply is held. `release.held` lists the requests
 * held so far.
 */
export async function holdRequests(
  scope: MockScope,
  url: MockUrl,
  {
    serverFirst = false,
    then,
    ...match
  }: MockMatch & {serverFirst?: boolean; then?: (route: Route) => unknown} = {},
) {
  let release!: () => void;
  const released = new Promise<void>((resolve) => (release = resolve));
  const held: Request[] = [];
  await routeMatching(scope, url, match, async (route) => {
    held.push(route.request());
    const response = serverFirst ? await route.fetch() : null;
    await released;
    if (then) await then(route);
    else if (response) await route.fulfill({response});
    else await route.fallback();
  });
  return Object.assign(() => release(), {held});
}

type StateRoute = (
  scope: MockScope,
  url: MockUrl,
  handler: (route: Route) => unknown,
  match?: MockMatch,
) => ReturnType<Page['route']>;

const stateRoute: StateRoute = (scope, url, handler, match = {}) =>
  routeMatching(scope, url, match, handler);

/** The bank provider's screens, logos and replies, which E2E never reaches. */
export const bankProvider: StateRoute = stateRoute;
/** A bank sync in progress or its outcome, which needs the bank provider. */
export const bankSync: StateRoute = stateRoute;
/** Rows a later bank sync removed while the page still shows them. */
export const removedByLaterSync: StateRoute = stateRoute;
/** A reply from an AI model, which is off in E2E. */
export const aiReply: StateRoute = stateRoute;
/** Counts, lengths or sizes too large to create through the API. */
export const worstCaseReply: StateRoute = stateRoute;
/** A stack-wide setting or a flag only the database sets, such as the operator flag or bank sync being off. */
export const stackSetting: StateRoute = stateRoute;
/** An outside service the app reports to or reads from, such as the error tracker or a push service. */
export const outsideService: StateRoute = stateRoute;

export function fulfillJson(route: Route, body: unknown, status = 200) {
  return route.fulfill({status, contentType: 'application/json', body: JSON.stringify(body)});
}

export function mockApi<Body>(page: Page, url: string, body: NoInfer<Body>, status = 200) {
  return page.route(url, (route) =>
    ['fetch', 'xhr'].includes(route.request().resourceType())
      ? fulfillJson(route, body, status)
      : route.fallback(),
  );
}

/** WebKit: refuses to fulfill a mocked 3xx. */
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
  const toast = toasts(scope.page()).filter({hasText: "Couldn't load more."});
  await expect(toast).toContainText('Too many requests for now. Try again in about 30 seconds.');
  expect(await countAfterToasts(scope.page(), scope.page().getByText(/Too many requests/))).toBe(1);
  await expect(rows).toHaveCount(loaded);
  await expect(scope.getByRole('button', {name: 'Load more'})).toBeVisible();
  expect(new Set(later.pages).size).toBe(1);

  later.failing = false;
  await toast.getByRole('button', {name: 'Try again'}).click();
  await expect(rows).toHaveCount(after);
  await expect(toast).toBeHidden();
  expect(new Set(later.pages).size).toBe(1);
}

export const FILE_IMPORT_OFF = {statusCode: 404, message: 'Not Found'};

export function mockFileImportOff(page: Page, apiUrl: string) {
  return mockApi<typeof FILE_IMPORT_OFF>(page, `${apiUrl}/bank-imports`, FILE_IMPORT_OFF, 404);
}

export function mockBankRefresh(page: Page) {
  return mockApi<BankSyncRun>(page, '**/bank-connections/*/refresh', successfulBankRefresh);
}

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

export async function mockEmptyHome(page: Page) {
  await mockApi<ReportingCurrency>(page, '**/reporting-currency', SETTLED_REPORTING_CURRENCY);
  await mockApi<null>(page, '**/bank-transactions/*/recurring?**', null);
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
  await mockApi<BankTransactionReviewCounts>(
    page,
    '**/bank-transactions/review-counts',
    EMPTY_REVIEW_COUNTS,
  );
  await page.route('**/tags/spending?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const start = params.get('period') ?? '';
    return fulfillJson(route, {
      baseCurrency: 'EUR',
      interval: params.get('interval') as TagSpending['interval'],
      start,
      end: start,
      through: null,
      tagged: '0.00',
      tags: [],
    } satisfies TagSpending);
  });
  await mockApi<BankTransactionTotals>(page, '**/bank-transactions/totals?**', {
    baseCurrency: null,
    spending: '0.00',
    income: '0.00',
    net: '0.00',
    count: 0,
    excluded: {missingBaseAmount: 0},
  });
  await mockApi<BankTransactionDayTotals>(page, '**/bank-transactions/day-totals?**', {
    baseCurrency: null,
    days: [],
  });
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
      unspentCategories: [],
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
  return mockApi<RecurringSeriesLists>(page, '**/recurring-series?**', {
    expenses: empty,
    income: empty,
  });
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
