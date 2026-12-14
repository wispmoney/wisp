import {queryOptions, useQuery} from '@tanstack/react-query';
import {
  type BreakdownInterval,
  MERCHANT_RANKING_MAX_LIMIT,
  type MerchantRanking,
} from '@wisp/contracts';

import {HOME_REFRESH_INTERVAL_MS} from '@/features/dashboard/api/refresh-interval';
import {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {api} from '@/utils/api';

export const merchantSpendingQuery = (interval: BreakdownInterval, period: string, asOf: string) =>
  queryOptions({
    queryKey: merchantQueryKeys.ranking(interval, period, asOf),
    // In one read, so no sync can move a merchant between two.
    queryFn: () =>
      api.get<MerchantRanking>(
        `/merchants/ranking?${new URLSearchParams({interval, period, asOf, limit: String(MERCHANT_RANKING_MAX_LIMIT)})}`,
      ),
    staleTime: HOME_REFRESH_INTERVAL_MS,
  });

/** Every merchant with spending in a period, biggest first. */
export function useMerchantSpending(interval: BreakdownInterval, period: string, asOf: string) {
  const accepted = useSettledCurrencyAccepted();
  const {data, isError, error, refetch} = useQuery({
    ...merchantSpendingQuery(interval, period, asOf),
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });
  // A ranking read on the other side of a currency change waits for its refetch.
  const ranking = data && accepted(data.baseCurrency) ? data : undefined;
  return {ranking, isError: !ranking && isError, error, refetch};
}
