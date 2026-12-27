import {queryOptions, useQuery} from '@tanstack/react-query';
import type {
  CashFlowInterval,
  MerchantGroupPeriodsQuery,
  ScopedMerchantGroupPeriods,
} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {api} from '@/utils/api';
import {latestWindow} from '@/utils/period-window';

function merchantPeriodsQueryOptions(id: string, interval: CashFlowInterval, asOf: string) {
  const {from, to} = latestWindow(interval, asOf);
  return queryOptions({
    queryKey: merchantQueryKeys.periods(id, interval, from, to, asOf),
    queryFn: () =>
      api.get<ScopedMerchantGroupPeriods>(
        `/merchants/${encodeURIComponent(id)}/periods?${new URLSearchParams({
          interval,
          from,
          to,
          asOf,
        } satisfies MerchantGroupPeriodsQuery)}`,
      ),
    select: (data) => {
      const first = data.periods.findIndex((period) => period.spent !== null);
      return {...data, periods: first < 0 ? [] : data.periods.slice(first)};
    },
    placeholderData: (previous?: ScopedMerchantGroupPeriods) =>
      previous?.interval === interval ? previous : undefined,
    refetchOnReconnect: 'always',
  });
}

export const useGetMerchantPeriods = (
  id: string,
  interval: CashFlowInterval,
  asOf: string,
  enabled = true,
) => useQuery({...merchantPeriodsQueryOptions(id, interval, asOf), enabled});
