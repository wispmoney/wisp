import {queryOptions, useQuery} from '@tanstack/react-query';
import {
  type BreakdownInterval,
  MERCHANT_RANKING_MAX_LIMIT,
  type ScopedMerchantRanking,
} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {HOME_REFRESH_INTERVAL_MS} from '@/features/dashboard/api/refresh-interval';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {api} from '@/utils/api';

export const merchantSpendingQuery = (interval: BreakdownInterval, period: string, asOf: string) =>
  queryOptions({
    queryKey: merchantQueryKeys.ranking(interval, period, asOf),
    queryFn: () =>
      api.get<ScopedMerchantRanking>(
        `/merchants/ranking?${new URLSearchParams({interval, period, asOf, limit: String(MERCHANT_RANKING_MAX_LIMIT)})}`,
      ),
    staleTime: HOME_REFRESH_INTERVAL_MS,
  });

export function useMerchantSpending(interval: BreakdownInterval, period: string, asOf: string) {
  const accepted = useSettledCurrencyAccepted();
  const {data, isError, error, refetch} = useQuery({
    ...merchantSpendingQuery(interval, period, asOf),
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });
  const ranking = data && accepted(data.baseCurrency) ? data : undefined;
  return {ranking, isError: !ranking && isError, error, refetch};
}
