import {queryOptions, useQuery} from '@tanstack/react-query';
import {BankConnectionAspsp} from '@wisp/contracts';

import {useBankSync} from '@/hooks/use-current-account';
import {api} from '@/utils/api';

import {bankQueryKeys} from './query-keys';

export const supportedBanksQueryOptions = queryOptions({
  queryKey: bankQueryKeys.supportedBanks,
  queryFn: async () => {
    return await api.get<BankConnectionAspsp[]>('/bank-connections/aspsps');
  },
  staleTime: 60 * 60_000,
  retry: false,
});

export const useGetSupportedBanks = (enabled: boolean) => {
  const bankSync = useBankSync();
  const {
    data: supportedBanks,
    dataUpdatedAt,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({...supportedBanksQueryOptions, enabled: enabled && bankSync});

  return {supportedBanks, dataUpdatedAt, isPending, isError, error, refetch};
};
