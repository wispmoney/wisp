import {useQuery} from '@tanstack/react-query';
import type {BankImportBanks} from '@wisp/contracts';

import {api} from '@/utils/api';

import {bankImportQueryKeys} from './use-bank-imports';

export function useBankImportBanks(proposalId: string, {enabled}: {enabled: boolean}) {
  return useQuery({
    enabled,
    queryKey: [...bankImportQueryKeys.banks, proposalId],
    queryFn: () =>
      api.get<BankImportBanks>(`/bank-imports/layout-proposals/${proposalId}/banks`, {
        quiet: true,
      }),
    select: ({banks}) => banks,
  });
}
