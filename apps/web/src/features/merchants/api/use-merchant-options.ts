import {keepPreviousData, useQuery} from '@tanstack/react-query';
import type {MerchantGroupsQuery, MerchantGroupsResponse} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {api} from '@/utils/api';

export const useMerchantOptions = (search: string, enabled = true) => {
  const query = search.trim();
  return useQuery({
    queryKey: merchantQueryKeys.options(query),
    queryFn: () => {
      const params = new URLSearchParams(
        query ? ({search: query} satisfies MerchantGroupsQuery) : {},
      );
      return api.get<MerchantGroupsResponse>(`/merchants?${params}`);
    },
    enabled,
    placeholderData: keepPreviousData,
    select: (response) => response.merchants,
  });
};
