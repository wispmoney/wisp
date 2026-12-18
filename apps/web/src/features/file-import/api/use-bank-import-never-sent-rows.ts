import {useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {
  type AddBankImportNeverSentRowsRequest,
  BANK_IMPORT_MAX_ROWS_PER_ADD,
  type BankImportNeverSentRow,
  type BankImportSummary,
} from '@wisp/contracts';

import {api} from '@/utils/api';

import {
  bankImportQueryKeys,
  invalidateAfterImportChange,
  storeImportSummary,
} from './use-bank-imports';

const readNeverSentRows = (importId: string) =>
  api.get<BankImportNeverSentRow[]>(`/bank-imports/${importId}/never-sent-rows`);

export function useBankImportNeverSentRows(importId: string, enabled: boolean) {
  return useQuery({
    queryKey: bankImportQueryKeys.neverSentRows(importId),
    queryFn: () => readNeverSentRows(importId),
    enabled,
    staleTime: Infinity,
    gcTime: 0,
  });
}

export function useFindAddedNeverSentRows(importId: string) {
  const queryClient = useQueryClient();
  return async (): Promise<string[]> => {
    const listedBeforeRead = (
      queryClient.getQueryData<BankImportNeverSentRow[]>(
        bankImportQueryKeys.neverSentRows(importId),
      ) ?? []
    ).map(({id}) => id);
    let fresh: BankImportNeverSentRow[];
    try {
      fresh = await queryClient.fetchQuery({
        queryKey: [...bankImportQueryKeys.neverSentRows(importId), 'reread'],
        queryFn: () => readNeverSentRows(importId),
        staleTime: 0,
        gcTime: 0,
        retry: false,
      });
    } catch {
      return [];
    }
    const listed = new Set(fresh.map(({id}) => id));
    queryClient.setQueryData<BankImportNeverSentRow[]>(
      bankImportQueryKeys.neverSentRows(importId),
      (previous = []) => {
        const known = new Set(previous.map(({id}) => id));
        return [...previous, ...fresh.filter(({id}) => !known.has(id))];
      },
    );
    return listedBeforeRead.filter((id) => !listed.has(id));
  };
}

export function useAddNeverSentRows() {
  const queryClient = useQueryClient();
  const {mutateAsync} = useMutation({
    mutationFn: async ({
      importId,
      rowIds,
      onAdded,
    }: {
      importId: string;
      rowIds: string[];
      onAdded: (rowIds: string[]) => void;
    }) => {
      let summary: BankImportSummary | null = null;
      for (let start = 0; start < rowIds.length; start += BANK_IMPORT_MAX_ROWS_PER_ADD) {
        const chunk = rowIds.slice(start, start + BANK_IMPORT_MAX_ROWS_PER_ADD);
        summary = await api.post<BankImportSummary>(
          `/bank-imports/${importId}/never-sent-rows/add`,
          {rowIds: chunk} satisfies AddBankImportNeverSentRowsRequest,
        );
        storeImportSummary(queryClient, summary);
        onAdded(chunk);
      }
      return summary!;
    },
    onSettled: () => void invalidateAfterImportChange(queryClient),
  });
  return {addNeverSentRows: mutateAsync};
}
