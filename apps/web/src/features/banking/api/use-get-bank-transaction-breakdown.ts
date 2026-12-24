import {queryOptions, useQuery} from '@tanstack/react-query';
import type {
  BankTransactionBreakdown,
  BankTransactionBreakdownQuery,
  BreakdownDimension,
  BreakdownInterval,
  ScopedBankTransactionBreakdown,
} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {api} from '@/utils/api';

import {HOME_REFRESH_INTERVAL_MS} from './refresh-interval';

type Breakdown<By extends BreakdownDimension> = By extends 'allCategories'
  ? BankTransactionBreakdown
  : ScopedBankTransactionBreakdown;

export const breakdownQueryOptions = <By extends BreakdownDimension>(
  interval: BreakdownInterval,
  by: By,
  from: string,
  to: string,
  asOf: string,
) =>
  queryOptions<Breakdown<By>>({
    queryKey: dashboardQueryKeys.breakdown(interval, by, from, to, asOf),
    queryFn: () => {
      const params = new URLSearchParams({
        interval,
        by,
        from,
        to,
        asOf,
      } satisfies BankTransactionBreakdownQuery);
      return api.get<Breakdown<By>>(`/bank-transactions/breakdown?${params.toString()}`);
    },
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    staleTime: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });

export const useGetBankTransactionBreakdown = <By extends BreakdownDimension>(
  interval: BreakdownInterval,
  by: By,
  from: string,
  to: string,
  asOf: string,
  enabled = true,
) => {
  const {data, isPending, isError, error, refetch} = useQuery({
    ...breakdownQueryOptions(interval, by, from, to, asOf),
    enabled,
  });

  return {breakdown: data, isPending, isError, error, refetch};
};
