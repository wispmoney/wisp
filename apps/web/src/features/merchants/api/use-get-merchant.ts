import {useQuery} from '@tanstack/react-query';
import type {MerchantGroup} from '@wisp/contracts';

import {api} from '@/utils/api';

import {merchantQueryKeys} from './merchant-query-keys';

/** Asks nothing while there is no `id`. */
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
