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
  // The provider's bank list rarely changes; Home shows its logos on every visit.
  staleTime: 60 * 60_000,
  retry: false,
});

/** The API refuses the bank list to an account without bank sync, so such an account never asks for it. */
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
