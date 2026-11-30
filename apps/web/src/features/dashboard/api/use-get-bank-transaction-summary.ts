import {useQuery} from '@tanstack/react-query';
import type {BankTransactionSummary} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {api} from '@/utils/api';

import {HOME_REFRESH_INTERVAL_MS} from './refresh-interval';

export const useGetBankTransactionSummary = (
  month: string,
  asOf: string,
  {enabled = true}: {enabled?: boolean} = {},
) => {
  const {data, isPending, isError, error, refetch} = useQuery<BankTransactionSummary>({
    enabled,
    queryKey: dashboardQueryKeys.summary(month, asOf),
    queryFn: () => {
      const params = new URLSearchParams({month, asOf});
      return api.get<BankTransactionSummary>(`/bank-transactions/summary?${params.toString()}`);
    },
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    staleTime: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });

  return {summary: data, isPending, isError, error, refetch};
};
