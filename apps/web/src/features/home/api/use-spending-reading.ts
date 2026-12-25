import {
  type QueryClient,
  hashKey,
  keepPreviousData,
  queryOptions,
  useQuery,
} from '@tanstack/react-query';
import type {HomeReadQuery, ReportScopeQuery, ScopedSpendingPace} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {lastAnswer} from '@/features/banking/api/last-answer';
import {api} from '@/utils/api';

import {FRESHNESS} from './use-home-reads';

export type HomeScope = {accounts: string[] | undefined; period: string | undefined};

function scopeParams({accounts, period}: HomeScope) {
  const params = new URLSearchParams({
    'scope[countThrough]': 'commonCoveredDay' satisfies ReportScopeQuery['countThrough'],
  });
  for (const id of accounts ?? []) params.append('scope[bankAccountIds][]', id);
  if (period) {
    params.set('scope[interval]', 'month' satisfies ReportScopeQuery['interval']);
    params.set('scope[period]', period);
  }
  return params;
}

const readPace = (asOf: string, scope: HomeScope) =>
  api.get<ScopedSpendingPace>(
    `/bank-transactions/spending-pace?${new URLSearchParams({asOf} satisfies HomeReadQuery)}&${scopeParams(scope)}`,
  );

const startsAfterCount = (pace: ScopedSpendingPace) =>
  pace.lastCoveredDay !== null && pace.lastCoveredDay < pace.start;

const spendingQueryOptions = (asOf: string, {accounts, period}: HomeScope) =>
  queryOptions({
    queryKey: dashboardQueryKeys.homeSpending(asOf, accounts ?? null, period ?? null),
    queryFn: async () => {
      const pace = await readPace(asOf, {accounts, period});
      if (period || !startsAfterCount(pace)) return pace;
      const counted = await readPace(asOf, {accounts, period: pace.lastCoveredDay!});
      const {heldBackBy, outOfDate} = pace.scope;
      return {...counted, scope: {...counted.scope, heldBackBy, outOfDate}};
    },
    ...FRESHNESS,
  });

export const lastSpending = (queryClient: QueryClient, {accounts, period}: HomeScope) =>
  lastAnswer<ScopedSpendingPace>(
    queryClient,
    dashboardQueryKeys.homeSpendingRoot,
    ([, , asOf, ...scope]) =>
      typeof asOf === 'string' && hashKey(scope) === hashKey([accounts ?? null, period ?? null]),
  );

export function useSpendingReading(asOf: string, scope: HomeScope) {
  const query = useQuery({
    ...spendingQueryOptions(asOf, scope),
    placeholderData: keepPreviousData,
  });
  return {
    pace: query.isPlaceholderData ? undefined : query.data,
    data: query.data,
    isPlaceholderData: query.isPlaceholderData,
    isError: query.isError,
    isPending: query.isPending,
    isPaused: query.isPaused,
    fetchStatus: query.fetchStatus,
    error: query.error,
    refetch: query.refetch,
  };
}
