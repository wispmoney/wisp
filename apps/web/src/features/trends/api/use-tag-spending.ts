import {queryOptions, useQuery} from '@tanstack/react-query';
import type {BreakdownInterval, PeriodSpendingQuery, ScopedTagSpending} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/banking/api/refresh-interval';
import {api} from '@/utils/api';

import {useFiguresAccepted} from './use-figures-accepted';

export const tagSpendingQuery = (interval: BreakdownInterval, period: string, asOf: string) =>
  queryOptions({
    queryKey: dashboardQueryKeys.tagSpending(interval, period, asOf),
    queryFn: () => {
      const params = new URLSearchParams({interval, period, asOf} satisfies PeriodSpendingQuery);
      return api.get<ScopedTagSpending>(`/tags/spending?${params.toString()}`);
    },
    staleTime: HOME_REFRESH_INTERVAL_MS,
  });

export function useTagSpending(interval: BreakdownInterval, period: string, asOf: string) {
  const accepted = useFiguresAccepted();
  const {data, isError, error, refetch} = useQuery({
    ...tagSpendingQuery(interval, period, asOf),
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });
  const spending =
    data && accepted({hasData: data.tags.length > 0, currency: data.baseCurrency})
      ? data
      : undefined;
  return {spending, isError: !spending && isError, error, refetch};
}
