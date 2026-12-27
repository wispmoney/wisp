import {queryOptions, useQuery} from '@tanstack/react-query';
import type {BankImportBanks} from '@wisp/contracts';

import {api} from '@/utils/api';

import {bankImportQueryKeys} from './use-bank-imports';

export const bankImportBanksQueryOptions = (proposalId: string) =>
  queryOptions({
    queryKey: [...bankImportQueryKeys.banks, proposalId],
    queryFn: () =>
      api.get<BankImportBanks>(`/bank-imports/layout-proposals/${proposalId}/banks`, {
        quiet: true,
      }),
    staleTime: 60_000,
    select: ({banks}) => banks,
  });

export function useBankImportBanks(proposalId: string, {enabled}: {enabled: boolean}) {
  return useQuery({...bankImportBanksQueryOptions(proposalId), enabled});
}
