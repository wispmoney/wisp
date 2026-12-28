import {queryOptions} from '@tanstack/react-query';
import type {
  BankTransactionBreakdownQuery,
  BreakdownDimension,
  BreakdownInterval,
  ScopedBankTransactionBreakdown,
} from '@wisp/contracts';

import {api} from '@/utils/api';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from './refresh-interval';

export const breakdownQueryOptions = (
  interval: BreakdownInterval,
  by: Exclude<BreakdownDimension, 'allCategories'>,
  from: string,
  to: string,
  asOf: string,
) =>
  queryOptions<ScopedBankTransactionBreakdown>({
    queryKey: dashboardQueryKeys.breakdown(interval, by, from, to, asOf),
    queryFn: () => {
      const params = new URLSearchParams({
        interval,
        by,
        from,
        to,
        asOf,
      } satisfies BankTransactionBreakdownQuery);
      return api.get<ScopedBankTransactionBreakdown>(
        `/bank-transactions/breakdown?${params.toString()}`,
      );
    },
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    staleTime: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });
