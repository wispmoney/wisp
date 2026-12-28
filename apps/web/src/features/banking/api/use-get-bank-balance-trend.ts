import {useQuery} from '@tanstack/react-query';
import type {BalanceTrendInterval, ScopedBankBalanceTrend} from '@wisp/contracts';

import {api} from '@/utils/api';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {scopedPath} from './report-scope';

const BALANCE_TREND_REFRESH_MS = 5 * 60_000;

export const useGetBankBalanceTrend = (
  interval: BalanceTrendInterval,
  from: string,
  to: string,
  asOf: string,
  {enabled = true, onlyAccount}: {enabled?: boolean; onlyAccount?: string} = {},
) =>
  useQuery<ScopedBankBalanceTrend>({
    enabled,
    queryKey: dashboardQueryKeys.balanceTrend(interval, from, to, asOf, onlyAccount),
    queryFn: () => {
      const path = '/bank-transactions/balance-trend';
      const range = {interval, from, to};
      return api.get<ScopedBankBalanceTrend>(
        onlyAccount
          ? scopedPath(path, asOf, {accounts: [onlyAccount], period: undefined}, range)
          : `${path}?${new URLSearchParams({...range, asOf})}`,
      );
    },
    refetchInterval: BALANCE_TREND_REFRESH_MS,
    staleTime: BALANCE_TREND_REFRESH_MS,
    refetchOnReconnect: 'always',
  });
