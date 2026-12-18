import {useQuery} from '@tanstack/react-query';
import type {MerchantGroup} from '@wisp/contracts';

import {api} from '@/utils/api';

import {merchantQueryKeys} from './merchant-query-keys';

export const useGetMerchant = (id: string | undefined) => {
  const {data, isPending, isError, error, refetch} = useQuery<MerchantGroup>({
    queryKey: merchantQueryKeys.detail(id ?? ''),
    queryFn: () => api.get<MerchantGroup>(`/merchants/${encodeURIComponent(id!)}`),
    enabled: id !== undefined,
    retry: false,
    refetchOnReconnect: 'always',
  });
  return {merchant: data, isPending, isError, error, refetch};
};
