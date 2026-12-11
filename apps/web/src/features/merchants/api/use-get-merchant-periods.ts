import {useQuery} from '@tanstack/react-query';
import type {
  CashFlowInterval,
  MerchantGroupPeriods,
  MerchantGroupPeriodsQuery,
} from '@wisp/contracts';

import {api} from '@/utils/api';

import {merchantQueryKeys} from './merchant-query-keys';

export const useGetMerchantPeriods = (
  id: string,
  interval: CashFlowInterval,
  from: string,
  to: string,
  asOf: string,
  enabled = true,
) => {
  const {data, isPending, isPlaceholderData, isError, error, refetch} =
    useQuery<MerchantGroupPeriods>({
      queryKey: merchantQueryKeys.periods(id, interval, from, to, asOf),
      enabled,
      queryFn: () =>
        api.get<MerchantGroupPeriods>(
          `/merchants/${encodeURIComponent(id)}/periods?${new URLSearchParams({
            interval,
            from,
            to,
            asOf,
          } satisfies MerchantGroupPeriodsQuery)}`,
        ),
      placeholderData: (previous) => (previous?.interval === interval ? previous : undefined),
      refetchOnReconnect: 'always',
    });
  return {periods: data, isPending, isPlaceholderData, isError, error, refetch};
};
