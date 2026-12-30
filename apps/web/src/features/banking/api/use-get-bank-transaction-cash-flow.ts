import {queryOptions, useQuery} from '@tanstack/react-query';
import type {CashFlowInterval, ScopedBankTransactionCashFlow} from '@wisp/contracts';

import {api} from '@/utils/api';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from './refresh-interval';

const cashFlowQueryOptions = (interval: CashFlowInterval, from: string, to: string, asOf: string) =>
  queryOptions({
    queryKey: dashboardQueryKeys.cashFlow(interval, from, to, asOf),
    queryFn: () =>
      api.get<ScopedBankTransactionCashFlow>(
        `/bank-transactions/cash-flow?${new URLSearchParams({interval, from, to, asOf})}`,
      ),
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    staleTime: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });

export const useGetBankTransactionCashFlow = (
  interval: CashFlowInterval,
  from: string,
  to: string,
  asOf: string,
) => {
  const {data, isPending, isPlaceholderData, isError, error, fetchStatus, refetch} = useQuery({
    ...cashFlowQueryOptions(interval, from, to, asOf),
    placeholderData: (previous) => (previous?.interval === interval ? previous : undefined),
  });

  return {cashFlow: data, isPending, isPlaceholderData, isError, error, fetchStatus, refetch};
};
