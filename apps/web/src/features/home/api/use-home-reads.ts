import {queryOptions, useQuery} from '@tanstack/react-query';
import type {DataCoverage, HomeReadQuery, SpendingPace} from '@wisp/contracts';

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
  const {data, isError, error, refetch} = useQuery<SpendingPace>({
    queryKey: dashboardQueryKeys.spendingPace(asOf),
    queryFn: () =>
      api.get<SpendingPace>(
        `/bank-transactions/spending-pace?${new URLSearchParams({asOf} satisfies HomeReadQuery)}`,
      ),
    ...FRESHNESS,
  });
  return {pace: data, isError, error, refetch};
}

export const dataCoverageQueryOptions = (asOf: string) =>
  queryOptions({
    queryKey: dashboardQueryKeys.coverage(asOf),
    queryFn: () =>
      api.get<DataCoverage>(
        `/bank-connections/coverage?${new URLSearchParams({asOf} satisfies HomeReadQuery)}`,
      ),
  });

export function useDataCoverage(asOf: string) {
  const {data, isError, error, refetch} = useQuery({
    ...dataCoverageQueryOptions(asOf),
    ...FRESHNESS,
  });
  return {coverage: data, isError, error, refetch};
}

export const RECENT_TRANSACTIONS = 5;

export function useRecentTransactions() {
  const query = useTransactionPages(
    dashboardQueryKeys.recentTransactions,
    {},
    {
      pageSize: RECENT_TRANSACTIONS,
      refetchInterval: HOME_REFRESH_INTERVAL_MS,
      staleTime: HOME_REFRESH_INTERVAL_MS,
    },
  );
  return {
    transactions: query.data?.pages[0]?.transactions,
    total: query.data?.pages[0]?.total,
    isError: query.isError,
    error: query.error,
    refetch: query.refetch,
  };
}
