import {useQueryClient} from '@tanstack/react-query';
import type {MerchantGroupsResponse} from '@wisp/contracts';

import {merchantQueryKeys} from './merchant-query-keys';
import {useGetMerchant} from './use-get-merchant';

/**
 * A merchant's name. While its own lookup is on its way, one chosen from a list of options is named from that list;
 * one set by a link has no name until the lookup answers.
 */
export const useMerchantName = (id: string | undefined) => {
  const queryClient = useQueryClient();
  const {merchant, isPending} = useGetMerchant(id);
  if (merchant || !isPending || id === undefined) return merchant?.name;
  return queryClient
    .getQueriesData<MerchantGroupsResponse>({queryKey: merchantQueryKeys.optionLists()})
    .flatMap(([, response]) => response?.merchants ?? [])
    .find((option) => option.id === id)?.name;
};
