import {queryOptions, useQuery} from '@tanstack/react-query';
import type {BreakdownInterval, PeriodSpendingQuery, ScopedPeriodSpending} from '@wisp/contracts';

import {useStartData} from '@/features/add-data/use-start-data';
import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/banking/api/refresh-interval';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {api} from '@/utils/api';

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
  const accepted = useSettledCurrencyAccepted();
  const {isHeld} = useStartData();
  const {data, isError, error, refetch} = useQuery({
    ...periodSpendingQuery(interval, period, asOf),
    enabled,
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });
  const spending = data && !isHeld && accepted(data.baseCurrency) ? data : undefined;
  return {spending, isError: !spending && isError, error, refetch};
}
