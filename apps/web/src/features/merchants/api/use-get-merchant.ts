import {queryOptions, useQuery} from '@tanstack/react-query';
import type {MerchantGroup} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {api} from '@/utils/api';

export const merchantQueryOptions = (id: string) =>
  queryOptions({
    queryKey: merchantQueryKeys.detail(id),
    queryFn: () => api.get<MerchantGroup>(`/merchants/${encodeURIComponent(id)}`),
    retry: false,
    refetchOnReconnect: 'always',
  });

export const useGetMerchant = (id: string | undefined) => {
  const {data, isPlaceholderData, isPending, isError, error, fetchStatus, refetch} = useQuery({
    ...merchantQueryOptions(id ?? ''),
    enabled: id !== undefined,
  });
  return {merchant: data, isPlaceholderData, isPending, isError, error, fetchStatus, refetch};
};
