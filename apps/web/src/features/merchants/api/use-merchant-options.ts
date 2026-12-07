import {keepPreviousData, useQuery} from '@tanstack/react-query';
import type {MerchantGroupsQuery, MerchantGroupsResponse} from '@wisp/contracts';

import {api} from '@/utils/api';

import {merchantQueryKeys} from './merchant-query-keys';

/**
 * The merchants to choose from, over every date: the most spent at first, or those whose name matches `search`.
 * `enabled: false` asks nothing, for a picker that is closed.
 */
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
