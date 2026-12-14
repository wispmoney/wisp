import type {Page} from '@playwright/test';
import type {
  BankAccountJoinCandidate,
  BankBalanceTrend,
  BankConnection,
  BankImportSummary,
  BankTransaction,
} from '@wisp/contracts';

import {API_URL} from '../fixtures';
import {fulfillJson, mockBankConnections} from './api-mocks';

export async function mockAccountsApi(
  page: Page,
  data: () => {
    connections: BankConnection[];
    imports?: BankImportSummary[];
    transactions?: BankTransaction[];
    trend?: BankBalanceTrend;
    /** Each account's last covered day, by account id. */
    coveredThrough?: Record<string, string | null>;
    joinCandidates?: BankAccountJoinCandidate[];
  },
) {
  await mockBankConnections(page, () => data().connections);
  await page.route(
    (url) => url.origin === API_URL && url.pathname === '/bank-imports',
    (route) => {
      const {imports} = data();
      return imports
        ? fulfillJson(route, {imports, mapper: false})
        : fulfillJson(route, {statusCode: 404, message: 'Not Found'}, 404);
    },
  );
  await page.route(
    (url) => url.origin === API_URL && url.pathname === '/bank-transactions',
    (route) => {
      const transactions = data().transactions ?? [];
      const url = new URL(route.request().url());
      const size = Number(url.searchParams.get('pagination[pageSize]') ?? 20);
      const ordered =
        url.searchParams.get('sort[order]') === 'ASC' ? [...transactions].reverse() : transactions;
      return fulfillJson(route, {transactions: ordered.slice(0, size), total: transactions.length});
    },
  );
  await page.route(
    (url) => url.origin === API_URL && url.pathname === '/bank-connections/coverage',
    (route) => {
      const asOf = new URL(route.request().url()).searchParams.get('asOf');
      const covered = Object.entries(data().coveredThrough ?? {});
      return fulfillJson(route, {
        from: asOf,
        to: asOf,
        lastCoveredDay:
          covered
            .map(([, day]) => day)
            .filter(Boolean)
            .sort()
            .pop() ?? null,
        accounts: covered.map(([bankAccountId, coveredThrough]) => ({
          bankAccountId,
          source: 'file',
          coveredThrough,
          ranges: [],
        })),
      });
    },
  );
  await page.route(
    (url) => url.origin === API_URL && url.pathname === '/bank-connections/join-candidates',
    (route) => fulfillJson(route, data().joinCandidates ?? []),
  );
  await page.route(
    (url) => url.origin === API_URL && url.pathname === '/bank-transactions/balance-trend',
    (route) =>
      fulfillJson(route, data().trend ?? {baseCurrency: 'EUR', interval: 'month', periods: []}),
  );
}

export function balanceTrend(
  /** `rate`: the reporting-currency amount of one unit of the account's own currency; 1 when absent. */
  accounts: {id: string; start: number; step: number; rate?: number}[],
  months = 12,
): BankBalanceTrend {
  const today = new Date();
  const periods = Array.from({length: months}, (_, index) => {
    const end = new Date(today.getFullYear(), today.getMonth() - months + 2 + index, 0);
    const last = index === months - 1;
    const day = last ? today : end;
    const date = `${day.getFullYear()}-${String(day.getMonth() + 1).padStart(2, '0')}-${String(day.getDate()).padStart(2, '0')}`;
    return {
      start: `${date.slice(0, 7)}-01`,
      end: date,
      complete: !last,
      total: null,
      unknownBalances: 0,
      accounts: accounts.map(({id, start, step, rate = 1}) => ({
        id,
        balance: ((start + step * index) * rate).toFixed(2),
        ownBalance: (start + step * index).toFixed(2),
      })),
    };
  });
  return {baseCurrency: 'EUR', interval: 'month', periods};
}
