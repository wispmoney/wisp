import {useQuery} from '@tanstack/react-query';
import type {TagMonthlyTotals, TagMonthlyTotalsQuery} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/dashboard/api/refresh-interval';
import {historyFrom} from '@/features/dashboard/utils/overview';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {api} from '@/utils/api';

/**
 * Each tag's spending and income by month over the history Insights reads, as of the local date `today`. Read only
 * when `enabled`, such as once the owner has a tag.
 */
export function useTagMonthlyTotals(today: string, enabled: boolean) {
  const from = historyFrom(today);
  const accepted = useFiguresCurrencyAccepted();
  const {data, isError, error, refetch} = useQuery({
    queryKey: dashboardQueryKeys.tagMonthlyTotals(from, today),
    queryFn: () => {
      const params = new URLSearchParams({from, to: today} satisfies TagMonthlyTotalsQuery);
      return api.get<TagMonthlyTotals>(`/tags/monthly-totals?${params.toString()}`);
    },
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    staleTime: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
    enabled,
  });
  // Totals read on the other side of a currency change wait for their refetch, like the other figures.
  const totals = data && (data.months.length === 0 || accepted(data.baseCurrency)) ? data : null;
  return {totals, isError: !totals && isError, error, refetch};
}
