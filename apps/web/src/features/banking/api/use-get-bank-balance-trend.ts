import {useQuery} from '@tanstack/react-query';
import type {BalanceTrendInterval, ScopedBankBalanceTrend} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {api} from '@/utils/api';

const BALANCE_TREND_REFRESH_MS = 5 * 60_000;

export const useGetBankBalanceTrend = (
  interval: BalanceTrendInterval,
  from: string,
  to: string,
  asOf: string,
  {enabled = true}: {enabled?: boolean} = {},
) => {
  const {data, isPending, isPlaceholderData, isError, error, refetch} =
    useQuery<ScopedBankBalanceTrend>({
      enabled,
      queryKey: dashboardQueryKeys.balanceTrend(interval, from, to, asOf),
      queryFn: () => {
        const params = new URLSearchParams({interval, from, to, asOf});
        return api.get<ScopedBankBalanceTrend>(
          `/bank-transactions/balance-trend?${params.toString()}`,
        );
      },
      placeholderData: (previous) => (previous?.interval === interval ? previous : undefined),
      refetchInterval: BALANCE_TREND_REFRESH_MS,
      staleTime: BALANCE_TREND_REFRESH_MS,
      refetchOnReconnect: 'always',
    });

  return {balanceTrend: data, isPending, isPlaceholderData, isError, error, refetch};
};
