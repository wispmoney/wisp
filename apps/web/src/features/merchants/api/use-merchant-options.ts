import {keepPreviousData, useQuery} from '@tanstack/react-query';
import type {MerchantGroupsQuery, MerchantGroupsResponse} from '@wisp/contracts';

import {api} from '@/utils/api';

import {merchantQueryKeys} from './merchant-query-keys';

/** The server lists the merchants most spent at first, over every date, or those whose name matches `search`. */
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
