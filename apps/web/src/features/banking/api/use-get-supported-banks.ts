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

const bankArtworkQueryOptions = {
  ...supportedBanksQueryOptions,
  queryFn: () =>
    api.get<BankConnectionAspsp[]>('/bank-connections/aspsps', {expectUnauthorized: true}),
};

export const useGetSupportedBanks = (
  enabled: boolean,
  {asArtwork = false}: {asArtwork?: boolean} = {},
) => {
  const bankSync = useBankSync();
  const {
    data: supportedBanks,
    dataUpdatedAt,
    isPending,
    isError,
    error,
    refetch,
  } = useQuery({
    ...(asArtwork ? bankArtworkQueryOptions : supportedBanksQueryOptions),
    enabled: enabled && bankSync,
  });

  return {supportedBanks, dataUpdatedAt, isPending, isError, error, refetch};
};
