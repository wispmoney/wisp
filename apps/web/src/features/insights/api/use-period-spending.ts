import {useQuery} from '@tanstack/react-query';
import type {BreakdownInterval, PeriodSpending, PeriodSpendingQuery} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/dashboard/api/refresh-interval';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {api} from '@/utils/api';

export function usePeriodSpending(
  interval: BreakdownInterval,
  period: string,
  asOf: string,
  enabled = true,
) {
  const accepted = useSettledCurrencyAccepted();
  const {data, isError, error, refetch} = useQuery({
    queryKey: dashboardQueryKeys.periodSpending(interval, period, asOf),
    queryFn: () => {
      const params = new URLSearchParams({interval, period, asOf} satisfies PeriodSpendingQuery);
      return api.get<PeriodSpending>(`/bank-transactions/period-spending?${params.toString()}`);
    },
    enabled,
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    staleTime: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });
  // Spending read on the other side of a currency change waits for its refetch.
  const spending = data && accepted(data.baseCurrency) ? data : undefined;
  return {spending, isError: !spending && isError, error, refetch};
}
