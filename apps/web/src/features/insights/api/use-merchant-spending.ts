import {useQuery} from '@tanstack/react-query';
import {
  type BreakdownInterval,
  MERCHANT_RANKING_MAX_LIMIT,
  type MerchantRanking,
  type MerchantRankingItem,
} from '@wisp/contracts';

import {HOME_REFRESH_INTERVAL_MS} from '@/features/dashboard/api/refresh-interval';
import {merchantQueryKeys} from '@/features/merchants/api/merchant-query-keys';
import {useFiguresCurrencyAccepted} from '@/features/reporting-currency/api/use-reporting-currency';
import {api} from '@/utils/api';

/** The merchants listed before all are asked for. */
export const TOP_MERCHANTS = 10;

const REFRESH = {
  refetchInterval: HOME_REFRESH_INTERVAL_MS,
  staleTime: HOME_REFRESH_INTERVAL_MS,
  refetchOnReconnect: 'always',
} as const;

/** A period's biggest merchants, or with `all` every one. */
export function useMerchantSpending(
  interval: BreakdownInterval,
  period: string,
  asOf: string,
  all: boolean,
) {
  const accepted = useFiguresCurrencyAccepted();
  const read = (offset: number, limit: number) =>
    api.get<MerchantRanking>(
      `/merchants/ranking?${new URLSearchParams({interval, period, asOf, offset: String(offset), limit: String(limit)})}`,
    );
  const top = useQuery({
    queryKey: merchantQueryKeys.ranking(interval, period, asOf, TOP_MERCHANTS),
    queryFn: () => read(0, TOP_MERCHANTS),
    ...REFRESH,
  });
  // Read from the first merchant on, so a sync in between can't leave one out at the seam with the top.
  const full = useQuery({
    queryKey: merchantQueryKeys.fullRanking(interval, period, asOf),
    queryFn: async () => {
      const merchants = new Map<string, MerchantRankingItem>();
      let page: MerchantRanking;
      let offset = 0;
      do {
        page = await read(offset, MERCHANT_RANKING_MAX_LIMIT);
        for (const merchant of page.merchants) merchants.set(merchant.id, merchant);
        offset += MERCHANT_RANKING_MAX_LIMIT;
      } while (offset < page.total);
      return {...page, merchants: [...merchants.values()]};
    },
    enabled: all,
    ...REFRESH,
  });
  // A ranking read on the other side of a currency change waits for its refetch.
  const everyone = all && full.data && accepted(full.data.baseCurrency) ? full.data : undefined;
  const ranking = everyone ?? (top.data && accepted(top.data.baseCurrency) ? top.data : undefined);
  return {
    ranking,
    isFull: everyone !== undefined,
    isError: !ranking && top.isError,
    error: top.error,
    refetch: top.refetch,
    isFetchingAll: all && full.isFetching,
    isAllError: all && !everyone && full.isError,
    allError: full.error,
    refetchAll: full.refetch,
  };
}
