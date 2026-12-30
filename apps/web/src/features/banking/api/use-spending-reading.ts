import {
  type QueryClient,
  hashKey,
  keepPreviousData,
  queryOptions,
  useQuery,
} from '@tanstack/react-query';
import type {ScopedSpendingPace} from '@wisp/contracts';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {lastAnswer} from './last-answer';
import {FRESHNESS} from './refresh-interval';
import {type ReportChoice, readScoped} from './report-scope';

const readPace = (client: QueryClient, asOf: string, choice: ReportChoice) =>
  readScoped<ScopedSpendingPace>(client, '/bank-transactions/spending-pace', asOf, choice);

const startsAfterCount = (pace: ScopedSpendingPace) =>
  pace.lastCoveredDay !== null && pace.lastCoveredDay < pace.start;

export const spendingQueryOptions = (asOf: string, choice: ReportChoice) =>
  queryOptions({
    queryKey: dashboardQueryKeys.spendingPace(asOf, choice),
    queryFn: async ({client}) => {
      const pace = await readPace(client, asOf, choice);
      if (choice.period || !startsAfterCount(pace)) return pace;
      const counted = await readPace(client, asOf, {
        ...choice,
        period: {interval: 'month', period: pace.lastCoveredDay!},
      });
      const {heldBackBy, outOfDate} = pace.scope;
      return {...counted, scope: {...counted.scope, heldBackBy, outOfDate}};
    },
    ...FRESHNESS,
  });

export const lastSpending = (queryClient: QueryClient, choice: ReportChoice) =>
  lastAnswer<ScopedSpendingPace>(
    queryClient,
    dashboardQueryKeys.spendingPaceRoot,
    ([, , asOf, ...rest]) =>
      typeof asOf === 'string' &&
      hashKey(rest) === hashKey(dashboardQueryKeys.spendingPace(asOf, choice).slice(3)),
  );

export function useSpendingReading(asOf: string, choice: ReportChoice) {
  const query = useQuery({
    ...spendingQueryOptions(asOf, choice),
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
