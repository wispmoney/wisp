import {useQuery} from '@tanstack/react-query';
import {
  type BreakdownInterval,
  MERCHANT_RANKING_MAX_LIMIT,
  type MerchantRanking,
  type MerchantRankingItem,
} from '@wisp/contracts';

import {HOME_REFRESH_INTERVAL_MS} from '@/features/dashboard/api/refresh-interval';
import {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';
import {useSettledCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {api} from '@/utils/api';

/** Times a ranking that changed between its pages is read before its last answer is taken. */
const MAX_READS = 3;

/** Every merchant with spending in a period, biggest first. */
export function useMerchantSpending(interval: BreakdownInterval, period: string, asOf: string) {
  const accepted = useSettledCurrencyAccepted();
  const {data, isError, error, refetch} = useQuery({
    queryKey: merchantQueryKeys.ranking(interval, period, asOf),
    queryFn: async () => {
      for (let reads = 1; ; reads++) {
        const {ranking, settled} = await readRanking({interval, period, asOf});
        if (settled || reads === MAX_READS) return ranking;
      }
    },
    refetchInterval: HOME_REFRESH_INTERVAL_MS,
    staleTime: HOME_REFRESH_INTERVAL_MS,
    refetchOnReconnect: 'always',
  });
  // A ranking read on the other side of a currency change waits for its refetch.
  const ranking = data && accepted(data.baseCurrency) ? data : undefined;
  return {ranking, isError: !ranking && isError, error, refetch};
}

/** All the ranking's pages; not `settled` when a sync moved merchants between two of them. */
async function readRanking(query: {interval: BreakdownInterval; period: string; asOf: string}) {
  const merchants = new Map<string, MerchantRankingItem>();
  let first: MerchantRanking | undefined;
  let same = true;
  let offset = 0;
  do {
    const page = await api.get<MerchantRanking>(
      `/merchants/ranking?${new URLSearchParams({...query, offset: String(offset), limit: String(MERCHANT_RANKING_MAX_LIMIT)})}`,
    );
    first ??= page;
    same &&= page.total === first.total && page.spending === first.spending;
    for (const merchant of page.merchants) merchants.set(merchant.id, merchant);
    offset += MERCHANT_RANKING_MAX_LIMIT;
  } while (offset < first.total);
  return {
    ranking: {...first, merchants: [...merchants.values()]},
    settled: same && merchants.size === first.total,
  };
}
