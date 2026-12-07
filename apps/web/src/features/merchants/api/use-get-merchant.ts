import {useQuery, useQueryClient} from '@tanstack/react-query';
import type {MerchantGroup, MerchantGroupsResponse} from '@wisp/contracts';

import {api} from '@/utils/api';

import {merchantQueryKeys} from './merchant-query-keys';

export const useGetMerchant = (id: string | undefined) => {
  const {data, isPending, isError, error, refetch} = useQuery<MerchantGroup>({
    queryKey: merchantQueryKeys.detail(id ?? ''),
    queryFn: () => api.get<MerchantGroup>(`/merchants/${encodeURIComponent(id!)}`),
    enabled: id !== undefined,
    // A merchant with no rows left answers 404; retrying would only delay saying so.
    retry: false,
    refetchOnReconnect: 'always',
  });
  return {merchant: data, isPending, isError, error, refetch};
};

/**
 * A merchant's name. While its own lookup is on its way, one chosen from a list of options is named from that list;
 * one set by a link has no name until the lookup answers.
 */
export const useMerchantName = (id: string | undefined) => {
  const queryClient = useQueryClient();
  const {merchant, isPending} = useGetMerchant(id);
  if (merchant || !isPending || id === undefined) return merchant?.name;
  return queryClient
    .getQueriesData<MerchantGroupsResponse>({queryKey: merchantQueryKeys.optionLists})
    .flatMap(([, response]) => response?.merchants ?? [])
    .find((option) => option.id === id)?.name;
};
