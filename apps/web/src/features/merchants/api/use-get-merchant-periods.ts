import {useQuery} from '@tanstack/react-query';
import type {
  CashFlowInterval,
  MerchantGroupPeriodsQuery,
  ScopedMerchantGroupPeriods,
} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {api} from '@/utils/api';

export const useGetMerchantPeriods = (
  id: string,
  interval: CashFlowInterval,
  from: string,
  to: string,
  asOf: string,
  enabled = true,
) => {
  const {data, isPending, isPlaceholderData, isError, error, refetch} =
    useQuery<ScopedMerchantGroupPeriods>({
      queryKey: merchantQueryKeys.periods(id, interval, from, to, asOf),
      enabled,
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
      placeholderData: (previous) => (previous?.interval === interval ? previous : undefined),
      refetchOnReconnect: 'always',
    });
  return {periods: data, isPending, isPlaceholderData, isError, error, refetch};
};
