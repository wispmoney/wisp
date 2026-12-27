import {keepPreviousData, queryOptions, useQuery} from '@tanstack/react-query';
import type {MerchantGroupsQuery, MerchantGroupsResponse} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {api} from '@/utils/api';

const merchantOptionsQueryOptions = (query: string) =>
  queryOptions({
    queryKey: merchantQueryKeys.options(query),
    queryFn: () => {
      const params = new URLSearchParams(
        query ? ({search: query} satisfies MerchantGroupsQuery) : {},
      );
      return api.get<MerchantGroupsResponse>(`/merchants?${params}`);
    },
    placeholderData: keepPreviousData,
    select: (response: MerchantGroupsResponse) => response.merchants,
  });

export const useMerchantOptions = (search: string, enabled = true) =>
  useQuery({...merchantOptionsQueryOptions(search.trim()), enabled});
