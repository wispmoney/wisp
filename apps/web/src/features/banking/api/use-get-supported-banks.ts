import {queryOptions, useQuery} from '@tanstack/react-query';
import {BankConnectionAspsp} from '@wisp/contracts';
import {useEffect} from 'react';

import {useBankSync} from '@/hooks/use-current-account';
import {endExpiredSession} from '@/query-client';
import {api} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';

import {bankQueryKeys} from './query-keys';

const supportedBanksQueryOptions = queryOptions({
  queryKey: bankQueryKeys.supportedBanks,
  queryFn: () =>
    api.get<BankConnectionAspsp[]>('/bank-connections/aspsps', {expectUnauthorized: true}),
  staleTime: 60 * 60_000,
  retry: false,
});

export const useGetSupportedBanks = (
  enabled: boolean,
  {asArtwork = false}: {asArtwork?: boolean} = {},
) => {
  const bankSync = useBankSync();
  const {
    data: supportedBanks,
    dataUpdatedAt,
    isPlaceholderData,
    isPending,
    isError,
    error,
    fetchStatus,
    refetch,
  } = useQuery({...supportedBanksQueryOptions, enabled: enabled && bankSync});
  const isSessionRefused = error instanceof HttpError && error.status === 401;
  useEffect(() => {
    if (isSessionRefused && !asArtwork) endExpiredSession();
  }, [isSessionRefused, asArtwork]);

  return {
    supportedBanks,
    dataUpdatedAt,
    isPlaceholderData,
    isPending,
    isError,
    error,
    fetchStatus,
    refetch,
  };
};
