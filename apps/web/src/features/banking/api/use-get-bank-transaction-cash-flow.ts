import {useQuery} from '@tanstack/react-query';
import type {CashFlowInterval, ScopedBankTransactionCashFlow} from '@wisp/contracts';

import {api} from '@/utils/api';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from './refresh-interval';

export const useGetBankTransactionCashFlow = (
  interval: CashFlowInterval,
  from: string,
  to: string,
  asOf: string,
) => {
  const {data, isPending, isPlaceholderData, isError, error, fetchStatus, refetch} =
    useQuery<ScopedBankTransactionCashFlow>({
      queryKey: dashboardQueryKeys.cashFlow(interval, from, to, asOf),
      queryFn: () => {
        const params = new URLSearchParams({interval, from, to, asOf});
        return api.get<ScopedBankTransactionCashFlow>(
          `/bank-transactions/cash-flow?${params.toString()}`,
        );
      },
      placeholderData: (previous) => (previous?.interval === interval ? previous : undefined),
      refetchInterval: HOME_REFRESH_INTERVAL_MS,
      staleTime: HOME_REFRESH_INTERVAL_MS,
      refetchOnReconnect: 'always',
    });

  return {cashFlow: data, isPending, isPlaceholderData, isError, error, fetchStatus, refetch};
};
