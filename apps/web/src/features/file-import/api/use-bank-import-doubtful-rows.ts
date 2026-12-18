import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  BankImportDoubtfulRow,
  BankImportSummary,
  ResolveBankImportDoubtfulRowRequest,
} from '@wisp/contracts';

import {api} from '@/utils/api';

import {
  bankImportQueryKeys,
  invalidateAfterImportChange,
  storeImportSummary,
} from './use-bank-imports';

export function useBankImportDoubtfulRows(importId: string) {
  return useQuery({
    queryKey: bankImportQueryKeys.doubtfulRows(importId),
    queryFn: () => api.get<BankImportDoubtfulRow[]>(`/bank-imports/${importId}/doubtful-rows`),
    staleTime: Infinity,
    gcTime: 0,
  });
}

export function useResolveDoubtfulRow() {
  const queryClient = useQueryClient();
  const {mutateAsync} = useMutation({
    mutationFn: ({
      importId,
      rowId,
      ...request
    }: ResolveBankImportDoubtfulRowRequest & {importId: string; rowId: string}) =>
      api.post<BankImportSummary>(
        `/bank-imports/${importId}/doubtful-rows/${rowId}/resolve`,
        request satisfies ResolveBankImportDoubtfulRowRequest,
      ),
    onSuccess: (summary) => {
      storeImportSummary(queryClient, summary);
      void invalidateAfterImportChange(queryClient);
    },
  });
  return {resolveDoubtfulRow: mutateAsync};
}
