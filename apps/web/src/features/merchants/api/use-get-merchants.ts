import {infiniteQueryOptions, keepPreviousData, useInfiniteQuery} from '@tanstack/react-query';
import {
  MERCHANT_LIST_DEFAULT_LIMIT,
  type MerchantGroupsQuery,
  type MerchantGroupsResponse,
} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {api} from '@/utils/api';

const merchantsQueryOptions = (
  search: string,
  range: {from: string; to: string} | null,
  limit = MERCHANT_LIST_DEFAULT_LIMIT,
  category?: MerchantGroupsQuery['category'],
) =>
  infiniteQueryOptions({
    enabled: range !== null,
    queryKey: merchantQueryKeys.list(search, range, limit, category),
    queryFn: ({pageParam}) => {
      const params = new URLSearchParams({
        offset: String(pageParam),
        limit: String(limit),
      });
      if (search) params.set('search', search);
      if (category) params.set('category', category);
      if (range) {
        const {from, to} = range satisfies Pick<MerchantGroupsQuery, 'from' | 'to'>;
        params.set('from', from);
        params.set('to', to);
      }
      return api.get<MerchantGroupsResponse>(`/merchants?${params}`);
    },
    initialPageParam: 0,
    getNextPageParam: (lastPage, pages) => {
      const loaded = pages.reduce((total, page) => total + page.merchants.length, 0);
      return loaded < lastPage.total && lastPage.merchants.length > 0 ? loaded : undefined;
    },
    placeholderData: keepPreviousData,
    refetchOnReconnect: 'always',
  });

export const useGetMerchants = (...request: Parameters<typeof merchantsQueryOptions>) =>
  useInfiniteQuery(merchantsQueryOptions(...request));
