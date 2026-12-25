import {queryOptions, useQuery} from '@tanstack/react-query';
import type {HomeReadQuery, StandsOut} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/banking/api/refresh-interval';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';
import {api} from '@/utils/api';

export const FRESHNESS = {
  refetchInterval: HOME_REFRESH_INTERVAL_MS,
  staleTime: HOME_REFRESH_INTERVAL_MS,
  refetchOnReconnect: 'always',
} as const;

const standsOutQueryOptions = (asOf: string) =>
  queryOptions({
    queryKey: dashboardQueryKeys.standsOut(asOf),
    queryFn: () =>
      api.get<StandsOut>(
        `/bank-transactions/stands-out?${new URLSearchParams({asOf} satisfies HomeReadQuery)}`,
      ),
  });

export function useStandsOut(asOf: string, {enabled}: {enabled: boolean}) {
  return useQuery({...standsOutQueryOptions(asOf), enabled, ...FRESHNESS});
}

const LATEST_TRANSACTIONS = 20;

export function useLatestTransactions() {
  const query = useTransactionPages(
    dashboardQueryKeys.recentTransactions,
    {},
    {
      pageSize: LATEST_TRANSACTIONS,
      refetchInterval: HOME_REFRESH_INTERVAL_MS,
      staleTime: HOME_REFRESH_INTERVAL_MS,
    },
  );
  return {
    data: query.data?.pages[0],
    isPlaceholderData: query.isPlaceholderData,
    isPending: query.isPending,
    isError: query.isError,
    error: query.error,
    fetchStatus: query.fetchStatus,
    refetch: query.refetch,
  };
}
