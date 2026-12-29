import {queryOptions, useQuery} from '@tanstack/react-query';
import type {BalanceTrendInterval, ScopedBankBalanceTrend} from '@wisp/contracts';

import {dashboardQueryKeys} from './aggregate-query-keys';
import {readScoped} from './report-scope';

const BALANCE_TREND_REFRESH_MS = 5 * 60_000;

type Counted = {onlyAccount?: string; accounts?: string[]};

const balanceTrendQueryOptions = (
  interval: BalanceTrendInterval,
  from: string,
  to: string,
  asOf: string,
  {onlyAccount, accounts}: Counted,
) =>
  queryOptions({
    queryKey: dashboardQueryKeys.balanceTrend(interval, from, to, asOf, onlyAccount, accounts),
    queryFn: ({client}) =>
      readScoped<ScopedBankBalanceTrend>(
        client,
        '/bank-transactions/balance-trend',
        asOf,
        {accounts: onlyAccount ? [onlyAccount] : accounts, period: undefined},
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
  {enabled = true, ...counted}: Counted & {enabled?: boolean} = {},
) => useQuery({...balanceTrendQueryOptions(interval, from, to, asOf, counted), enabled});
