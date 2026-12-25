import {
  type APIResponse,
  type BrowserContext,
  Locator,
  Page,
  type Request,
  Route,
  expect,
} from '@playwright/test';
import {
  type BankAccountJoinCandidate,
  type BankAccountJoinUndoError,
  type BankConnection,
  type BankConnectionAspsp,
  type BankImportError,
  type BankSyncRun,
  type BankTransactionBreakdown,
  type BankTransactionDayTotals,
  type BankTransactionReviewCounts,
  type BankTransactionTotals,
  type BankTransactionUndoError,
  type BankTransactionsResponse,
  type DataCoverage,
  type ErrorResponse,
  INVALID_REQUEST_CODE,
  INVALID_REQUEST_MESSAGE,
  type InvalidRequestError,
  REPORTING_CURRENCIES,
  type RecurringChanges,
  type ReportingCurrency,
  type ScopedBankBalanceTrend,
  type ScopedBankTransactionBreakdown,
  type ScopedBankTransactionCashFlow,
  type ScopedMerchantRanking,
  type ScopedOneOffPurchases,
  type ScopedPeriodSpending,
  type ScopedRecurringSeriesLists,
  type ScopedSpendingPace,
  type ScopedStandsOut,
  type ScopedTagSpending,
  bankNameSpelling,
} from '@wisp/contracts';

import {successfulBankRefresh} from '../data/bank-sync-run.data';
import {reportScope} from '../data/report-scope.data';
import {countAfterToasts, toasts} from './toasts';

export type MockScope = Page | BrowserContext;
type ErrorBody =
  ErrorResponse | BankImportError | BankAccountJoinUndoError | BankTransactionUndoError;

export const MALFORMED_REQUEST: InvalidRequestError = {
  statusCode: 400,
  code: INVALID_REQUEST_CODE,
  message: INVALID_REQUEST_MESSAGE,
  fields: [{field: 'example', rule: 'Must be text.'}],
};

export const TOO_MANY_REQUESTS: ErrorResponse = {
  statusCode: 429,
  error: 'Too Many Requests',
  message: 'Too Many Requests',
  retryAfterSeconds: 30,
};
export type MockUrl = Parameters<Page['route']>[0];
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

export function errorReply(
  scope: MockScope,
  url: MockUrl,
  {status = 500, body, ...match}: MockMatch & {status?: number; body?: ErrorBody} = {},
) {
  return routeMatching(scope, url, match, (route) =>
    body === undefined ? route.fulfill({status}) : fulfillJson<ErrorBody>(route, body, status),
  );
}

export function rateLimited(
  scope: MockScope,
  url: MockUrl,
  {
    body = TOO_MANY_REQUESTS,
    headers,
    ...match
  }: MockMatch & {body?: ErrorResponse; headers?: Record<string, string>} = {},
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

export function loseConnection(
  scope: MockScope,
  url: MockUrl,
  {error = 'failed', ...match}: MockMatch & {error?: 'failed' | 'internetdisconnected'} = {},
) {
  return routeMatching(scope, url, match, (route) => route.abort(error));
}

export async function loseReplies(
  scope: MockScope,
  url: MockUrl,
  {arrives = true, ...match}: MockMatch & {arrives?: boolean} = {},
) {
  const lost: Request[] = [];
  await routeMatching(scope, url, match, async (route) => {
    if (arrives) await route.fetch();
    lost.push(route.request());
    await route.abort('internetdisconnected');
  });
  return lost;
}

export function failChunkLoad(
  scope: MockScope,
  url: MockUrl,
  {status = 404, ...match}: MockMatch & {status?: number} = {},
) {
  return routeMatching(scope, url, match, (route) => route.fulfill({status, body: ''}));
}

export async function pageCodeThrows(
  page: Page,
  url: MockUrl,
  error = "new Error('Example page error')",
) {
  const mended = 'test-page-code-mended';
  await routeMatching(page, url, {}, async (route) => {
    const response = await route.fetch();
    const code = await response.text();
    // Safari: a reload may run its stored copy of a module without asking for the file again.
    const body = `if (!sessionStorage.getItem('${mended}')) throw ${error};\n${code}`;
    await route.fulfill({response, body});
  });
  return () => page.evaluate((key) => sessionStorage.setItem(key, 'yes'), mended);
}

export function slowReplies(scope: MockScope, url: MockUrl, ms: number, match: MockMatch = {}) {
  return routeMatching(scope, url, match, async (route) => {
    await new Promise((resolve) => setTimeout(resolve, ms));
    await route.fallback();
  });
}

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
    const response = serverFirst ? await route.fetch() : null;
    held.push(route.request());
    await released;
    if (then) await then(route);
    else if (response) await route.fulfill({response});
    else await route.fallback();
  });
  return Object.assign(() => release(), {held});
}

export async function staggerHome(page: Page, answers: [string, number][]) {
  const state = {pending: 0};
  const releases: (() => void)[] = [];
  for (const [url, delay] of answers)
    releases.push(
      await holdRequests(page, url, {
        then: async (route) => {
          state.pending++;
          await new Promise((resolve) => setTimeout(resolve, delay));
          await route.fallback();
          state.pending--;
        },
      }),
    );
  return {state, release: () => releases.forEach((release) => release())};
}

type StateRoute = (
  scope: MockScope,
  url: MockUrl,
  handler: (route: Route) => unknown,
  match?: MockMatch,
) => ReturnType<Page['route']>;

const stateRoute: StateRoute = (scope, url, handler, match = {}) =>
  routeMatching(scope, url, match, handler);

export const bankProvider: StateRoute = stateRoute;
export const bankSync: StateRoute = stateRoute;
export const removedByLaterSync: StateRoute = stateRoute;
export const aiReply: StateRoute = stateRoute;
export const worstCaseReply: StateRoute = stateRoute;
export const stackSetting: StateRoute = stateRoute;
export const outsideService: StateRoute = stateRoute;

export function fulfillJson<Body>(
  route: Route,
  body: NoInfer<Body>,
  reply: number | APIResponse = 200,
) {
  const json = {contentType: 'application/json', body: JSON.stringify(body)};
  return route.fulfill(
    typeof reply === 'number' ? {status: reply, ...json} : {response: reply, ...json},
  );
}

export function fulfillError(route: Route, statusCode: number, message = 'Internal server error') {
  return fulfillJson<ErrorResponse>(route, {statusCode, message}, statusCode);
}

export function mockApi<Body>(page: Page, url: string, body: NoInfer<Body>, status = 200) {
  return page.route(url, (route) =>
    ['fetch', 'xhr'].includes(route.request().resourceType())
      ? fulfillJson<Body>(route, body, status)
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
  const state = {failing: true, pages: [] as string[], answer: Promise.resolve()};
  await page.route(url, async (route) => {
    const request = route.request();
    const later = ['fetch', 'xhr'].includes(request.resourceType())
      ? isLater(new URL(request.url()).searchParams)
      : null;
    if (later === null) return route.fallback();
    state.pages.push(later);
    await state.answer;
    if (state.failing) return fulfillJson<ErrorResponse>(route, TOO_MANY_REQUESTS, 429);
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
  await expect(toast).toContainText('Too many requests. Try again in about 30 seconds.');
  expect(await countAfterToasts(scope.page(), scope.page().getByText(/Too many requests/))).toBe(1);
  await expect(rows).toHaveCount(loaded);
  await expect(scope.getByRole('button', {name: 'Load more'})).toBeVisible();
  expect(new Set(later.pages).size).toBe(1);

  const tryAgain = toast.getByRole('button', {name: 'Try again'});
  const refused = later.pages.length;
  await tryAgain.click();
  await expect.poll(() => later.pages.length).toBeGreaterThan(refused);
  await expect(toast).toBeVisible();
  await expect(tryAgain).not.toHaveAttribute('aria-busy');

  later.failing = false;
  let answer!: () => void;
  later.answer = new Promise((resolve) => (answer = resolve));
  try {
    await tryAgain.click();
    await expect(tryAgain).toHaveAttribute('aria-busy', 'true');
  } finally {
    answer();
  }
  await expect(rows).toHaveCount(after);
  await expect(toast).toBeHidden();
  expect(new Set(later.pages).size).toBe(1);
}

export const FILE_IMPORT_OFF: ErrorResponse = {statusCode: 404, message: 'Not Found'};

export function mockFileImportOff(page: Page, apiUrl: string) {
  return mockApi<ErrorResponse>(page, `${apiUrl}/bank-imports`, FILE_IMPORT_OFF, 404);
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
  await page.route('**/bank-connections/join-candidates', (route) =>
    fulfillJson<BankAccountJoinCandidate[]>(route, []),
  );
  return routeBankConnectionsApi(page, (route) =>
    fulfillJson<BankConnection[]>(
      route,
      (typeof connections === 'function' ? connections() : connections).map(withSyncedBankNames),
    ),
  );
}

function withSyncedBankNames(connection: BankConnection): BankConnection {
  if (connection.provider === 'file') return connection;
  return {
    ...connection,
    bankAccounts: connection.bankAccounts.map((account) => ({
      ...account,
      bankName: bankNameSpelling(connection.aspspName),
    })),
  };
}

export function transformBankConnections(
  page: Page,
  transform: (connections: BankConnection[]) => BankConnection[],
) {
  return routeBankConnectionsApi(page, async (route) => {
    const response = await route.fetch();
    const connections = (await response.json()) as BankConnection[];
    await fulfillJson<BankConnection[]>(route, transform(connections), response);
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
  await mockApi<BankConnectionAspsp[]>(page, '**/bank-connections/aspsps', []);
  const chart = (route: Route) => {
    const params = new URL(route.request().url()).searchParams;
    return {
      baseCurrency: null,
      interval: params.get('interval') as ScopedBankTransactionCashFlow['interval'],
      periods: [],
      scope: reportScope(params.get('from'), null),
    };
  };
  await page.route('**/bank-transactions/cash-flow?**', (route) =>
    fulfillJson<ScopedBankTransactionCashFlow>(route, chart(route)),
  );
  await page.route('**/bank-transactions/balance-trend?**', (route) =>
    fulfillJson<ScopedBankBalanceTrend>(route, chart(route)),
  );
  await page.route('**/bank-transactions/breakdown?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const by = params.get('by') as BankTransactionBreakdown['by'];
    const {scope, ...breakdown} = {...chart(route), by};
    return fulfillJson<BankTransactionBreakdown | ScopedBankTransactionBreakdown>(
      route,
      by === 'allCategories' ? breakdown : {...breakdown, scope},
    );
  });
  await mockApi<BankTransactionReviewCounts>(
    page,
    '**/bank-transactions/review-counts',
    EMPTY_REVIEW_COUNTS,
  );
  await page.route('**/tags/spending?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const start = params.get('period') ?? '';
    return fulfillJson<ScopedTagSpending>(route, {
      baseCurrency: 'EUR',
      interval: params.get('interval') as ScopedTagSpending['interval'],
      start,
      end: start,
      through: null,
      tagged: '0.00',
      tags: [],
      unspentTags: [],
      scope: reportScope(start, null),
    });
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
    return fulfillJson<ScopedPeriodSpending>(route, {
      baseCurrency: null,
      interval: params.get('interval') as ScopedPeriodSpending['interval'],
      start,
      end: start,
      through: null,
      firstDate: null,
      lastCoveredDay: null,
      comparisons: {usual: null, previous: null, lastYear: null},
      total: {spending: '0.00', usual: null, previous: null, lastYear: null},
      categories: [],
      unspentCategories: [],
      excluded: {missingBaseAmount: 0},
      scope: reportScope(start, null),
    });
  });
  await page.route('**/bank-transactions/one-off-purchases?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const start = params.get('period') ?? '';
    return fulfillJson<ScopedOneOffPurchases>(route, {
      baseCurrency: 'EUR',
      interval: params.get('interval') as ScopedOneOffPurchases['interval'],
      start,
      end: start,
      through: start,
      purchases: [],
      scope: reportScope(start, start),
    });
  });
  await page.route('**/recurring-series/changes?**', (route) =>
    fulfillJson<RecurringChanges>(route, {
      month: new URL(route.request().url()).searchParams.get('month') ?? '',
      changes: [],
    }),
  );
  const monthOf = (route: Route) => {
    const month = (new URL(route.request().url()).searchParams.get('asOf') ?? '').slice(0, 7);
    const days = new Date(Date.UTC(Number(month.slice(0, 4)), Number(month.slice(5, 7)), 0));
    const start = `${month}-01`;
    return {month, days: days.getUTCDate(), start, end: days.toISOString().slice(0, 10)};
  };
  await page.route('**/bank-transactions/spending-pace?**', (route) => {
    const {month, days, start, end} = monthOf(route);
    return fulfillJson<ScopedSpendingPace>(route, {
      baseCurrency: null,
      month,
      interval: 'month',
      start,
      end,
      daysInMonth: days,
      lastCoveredDay: null,
      daily: [],
      uncovered: [],
      spending: null,
      income: null,
      excluded: {missingBaseAmount: 0},
      usual: null,
      comparisons: {previous: null, lastYear: null},
      scope: reportScope(start, null),
    });
  });
  await page.route('**/bank-transactions/stands-out?**', (route) => {
    const {month, start, end} = monthOf(route);
    return fulfillJson<ScopedStandsOut>(route, {
      baseCurrency: null,
      month,
      interval: 'month',
      start,
      end,
      items: [],
      scope: reportScope(start, null),
    });
  });
  await page.route('**/bank-connections/coverage?**', (route) => {
    const asOf = new URL(route.request().url()).searchParams.get('asOf') ?? '';
    return fulfillJson<DataCoverage>(route, {
      from: asOf,
      to: asOf,
      lastCoveredDay: null,
      accounts: [],
    });
  });
  await mockEmptyRecurringLists(page);
  await page.route('**/bank-transactions?**', (route) =>
    ['fetch', 'xhr'].includes(route.request().resourceType())
      ? fulfillJson<BankTransactionsResponse>(route, {transactions: [], total: 0})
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
  return mockApi<ScopedRecurringSeriesLists>(page, '**/recurring-series?**', {
    expenses: empty,
    income: empty,
    scope: reportScope(null, null),
  });
}

export function mockMerchantRanking(page: Page) {
  return page.route('**/merchants/ranking?**', (route) => {
    const params = new URL(route.request().url()).searchParams;
    const period = params.get('period') ?? '';
    return fulfillJson<ScopedMerchantRanking>(route, {
      baseCurrency: null,
      interval: params.get('interval') as ScopedMerchantRanking['interval'],
      start: period,
      end: period,
      through: period,
      comparedPeriods: {usual: null, previous: null, lastYear: null},
      spending: '0.00',
      merchants: [],
      unspentMerchants: [],
      total: 0,
      scope: reportScope(period, period),
    });
  });
}
