import {queryOptions, useQuery} from '@tanstack/react-query';
import type {MerchantGroupsResponse} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {api} from '@/utils/api';

const matchingMerchantsQueryOptions = (search: string, limit: number) =>
  queryOptions({
    queryKey: merchantQueryKeys.matching(search, limit),
    queryFn: ({signal}) =>
      api.get<MerchantGroupsResponse>(
        `/merchants?${new URLSearchParams({search, limit: String(limit)})}`,
        {signal},
      ),
  });

export const useMatchingMerchants = (
  search: string,
  {limit, enabled}: {limit: number; enabled: boolean},
) => useQuery({...matchingMerchantsQueryOptions(search, limit), enabled});
