import {useQuery} from '@tanstack/react-query';
import type {MerchantGroup} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';
import {api} from '@/utils/api';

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
