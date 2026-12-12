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

/** The merchants listed before the rest is asked for. */
export const TOP_MERCHANTS = 10;

const REFRESH = {
  refetchInterval: HOME_REFRESH_INTERVAL_MS,
  staleTime: HOME_REFRESH_INTERVAL_MS,
  refetchOnReconnect: 'always',
} as const;

/** A period's biggest merchants, and with `all` every one after them. */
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
  const rest = useQuery({
    queryKey: merchantQueryKeys.rankingRest(interval, period, asOf, TOP_MERCHANTS),
    queryFn: async () => {
      const merchants: MerchantRankingItem[] = [];
      let page: MerchantRanking;
      let offset = TOP_MERCHANTS;
      do {
        page = await read(offset, MERCHANT_RANKING_MAX_LIMIT);
        merchants.push(...page.merchants);
        offset += MERCHANT_RANKING_MAX_LIMIT;
      } while (offset < page.total);
      return {baseCurrency: page.baseCurrency, merchants};
    },
    enabled: all,
    ...REFRESH,
  });
  // A ranking read on the other side of a currency change waits for its refetch.
  const ranking = top.data && accepted(top.data.baseCurrency) ? top.data : undefined;
  const others = all && rest.data && accepted(rest.data.baseCurrency) ? rest.data : undefined;
  return {
    ranking,
    rest: others?.merchants,
    isError: !ranking && top.isError,
    error: top.error,
    refetch: top.refetch,
    restError: all && !others && rest.isError ? rest.error : null,
    refetchRest: rest.refetch,
  };
}
