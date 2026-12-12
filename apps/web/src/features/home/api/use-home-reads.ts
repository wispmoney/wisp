import {queryOptions, useQuery} from '@tanstack/react-query';
import type {DataCoverage, HomeReadQuery, SpendingPace, StandsOut} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {useTransactionPages} from '@/features/banking/api/use-transaction-pages';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/dashboard/api/refresh-interval';
import {api} from '@/utils/api';

const FRESHNESS = {
  refetchInterval: HOME_REFRESH_INTERVAL_MS,
  staleTime: HOME_REFRESH_INTERVAL_MS,
  refetchOnReconnect: 'always',
} as const;

export function useSpendingPace(asOf: string) {
  const {data, isPending, isError, error, fetchStatus, refetch} = useQuery<SpendingPace>({
    queryKey: dashboardQueryKeys.spendingPace(asOf),
    queryFn: () =>
      api.get<SpendingPace>(
        `/bank-transactions/spending-pace?${new URLSearchParams({asOf} satisfies HomeReadQuery)}`,
      ),
    ...FRESHNESS,
  });
  return {data, isPending, isError, error, fetchStatus, refetch};
}

export function useStandsOut(asOf: string, {enabled}: {enabled: boolean}) {
  const {data, isError, error, refetch} = useQuery<StandsOut>({
    queryKey: dashboardQueryKeys.standsOut(asOf),
    queryFn: () =>
      api.get<StandsOut>(
        `/bank-transactions/stands-out?${new URLSearchParams({asOf} satisfies HomeReadQuery)}`,
      ),
    enabled,
    ...FRESHNESS,
  });
  return {data, isError, error, refetch};
}

export const dataCoverageQueryOptions = (asOf: string) =>
  queryOptions({
    queryKey: dashboardQueryKeys.coverage(asOf),
    queryFn: () =>
      api.get<DataCoverage>(
        `/bank-connections/coverage?${new URLSearchParams({asOf} satisfies HomeReadQuery)}`,
      ),
  });

/** Room for the most rows Home shows; one of the page sizes the API accepts. */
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
    isPending: query.isPending,
    isError: query.isError,
    error: query.error,
    fetchStatus: query.fetchStatus,
    refetch: query.refetch,
  };
}
