import {queryOptions, useQuery} from '@tanstack/react-query';
import type {BreakdownInterval, PeriodSpendingQuery, ScopedPeriodSpending} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/banking/api/refresh-interval';
import {api} from '@/utils/api';

import {useFiguresAccepted} from './use-figures-accepted';

export const periodSpendingQuery = (interval: BreakdownInterval, period: string, asOf: string) =>
  queryOptions({
    queryKey: dashboardQueryKeys.periodSpending(interval, period, asOf),
    queryFn: () => {
      const params = new URLSearchParams({interval, period, asOf} satisfies PeriodSpendingQuery);
      return api.get<ScopedPeriodSpending>(
        `/bank-transactions/period-spending?${params.toString()}`,
      );
    },
    staleTime: HOME_REFRESH_INTERVAL_MS,
  });

export function usePeriodSpending(
  interval: BreakdownInterval,
  period: string,
  asOf: string,
  enabled = true,
) {
  const accepted = useFiguresAccepted();
  const {data, isError, error, refetch} = useQuery({
    ...periodSpendingQuery(interval, period, asOf),
    enabled,
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });
  const spending =
    data && accepted({hasData: data.firstDate !== null, currency: data.baseCurrency})
      ? data
      : undefined;
  return {spending, isError: !spending && isError, error, refetch};
}
