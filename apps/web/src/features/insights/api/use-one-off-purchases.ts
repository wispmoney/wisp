import {queryOptions, useQuery} from '@tanstack/react-query';
import type {BreakdownInterval, OneOffPurchases, OneOffPurchasesQuery} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/dashboard/api/refresh-interval';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {api} from '@/utils/api';

export const oneOffPurchasesQuery = (interval: BreakdownInterval, period: string, asOf: string) =>
  queryOptions({
    queryKey: dashboardQueryKeys.oneOffPurchases(interval, period, asOf),
    queryFn: () => {
      const params = new URLSearchParams({interval, period, asOf} satisfies OneOffPurchasesQuery);
      return api.get<OneOffPurchases>(`/bank-transactions/one-off-purchases?${params.toString()}`);
    },
    staleTime: HOME_REFRESH_INTERVAL_MS,
  });

export function useOneOffPurchases(interval: BreakdownInterval, period: string, asOf: string) {
  const accepted = useSettledCurrencyAccepted();
  const {data, isError, error, refetch} = useQuery({
    ...oneOffPurchasesQuery(interval, period, asOf),
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });
  // Purchases read on the other side of a currency change wait for their refetch.
  const oneOffs = data && accepted(data.baseCurrency) ? data : undefined;
  return {oneOffs, isError, error, refetch};
}
