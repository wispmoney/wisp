import {queryOptions, useQuery} from '@tanstack/react-query';
import type {BalanceTrendInterval, ScopedBankBalanceTrend} from '@wisp/contracts';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {readScoped} from './report-scope';

const BALANCE_TREND_REFRESH_MS = 5 * 60_000;

const balanceTrendQueryOptions = (
  interval: BalanceTrendInterval,
  from: string,
  to: string,
  asOf: string,
  onlyAccount: string | undefined,
) =>
  queryOptions({
    queryKey: dashboardQueryKeys.balanceTrend(interval, from, to, asOf, onlyAccount),
    queryFn: ({client}) =>
      readScoped<ScopedBankBalanceTrend>(
        client,
        '/bank-transactions/balance-trend',
        asOf,
        {accounts: onlyAccount ? [onlyAccount] : undefined, period: undefined},
        {interval, from, to, ...(onlyAccount && {outOfDate: 'carryOn'})},
      ),
    refetchInterval: BALANCE_TREND_REFRESH_MS,
    staleTime: BALANCE_TREND_REFRESH_MS,
    refetchOnReconnect: 'always',
  });

export const useGetBankBalanceTrend = (
  interval: BalanceTrendInterval,
  from: string,
  to: string,
  asOf: string,
  {enabled = true, onlyAccount}: {enabled?: boolean; onlyAccount?: string} = {},
) => useQuery({...balanceTrendQueryOptions(interval, from, to, asOf, onlyAccount), enabled});
