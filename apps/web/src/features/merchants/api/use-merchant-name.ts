import {useQueryClient} from '@tanstack/react-query';
import type {MerchantGroupsResponse} from '@wisp/contracts';

import {merchantQueryKeys} from '@/features/banking/api/merchant-query-keys';

import {useGetMerchant} from './use-get-merchant';

export const useMerchantName = (id: string | undefined) => {
  const queryClient = useQueryClient();
  const {merchant, isPending} = useGetMerchant(id);
  if (merchant || !isPending || id === undefined) return merchant?.name;
  return queryClient
    .getQueriesData<MerchantGroupsResponse>({queryKey: merchantQueryKeys.optionLists()})
    .flatMap(([, response]) => response?.merchants ?? [])
    .find((option) => option.id === id)?.name;
};
