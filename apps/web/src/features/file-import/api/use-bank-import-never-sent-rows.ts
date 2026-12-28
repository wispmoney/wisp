import {queryOptions, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import {
  type AddBankImportNeverSentRowsRequest,
  BANK_IMPORT_MAX_ROWS_PER_ADD,
  type BankImportNeverSentRow,
  type BankImportSummary,
} from '@wisp/contracts';

import {useAwaitedRead} from '@/hooks/use-awaited-read';
import {api} from '@/utils/api';

import {
  bankImportQueryKeys,
  invalidateAfterImportChange,
  storeImportSummary,
} from './use-bank-imports';

const readNeverSentRows = (importId: string) =>
  api.get<BankImportNeverSentRow[]>(`/bank-imports/${importId}/never-sent-rows`);

const neverSentRowsQueryOptions = (importId: string) =>
  queryOptions({
    queryKey: bankImportQueryKeys.neverSentRows(importId),
    queryFn: () => readNeverSentRows(importId),
    staleTime: Infinity,
    gcTime: 0,
  });

export const useBankImportNeverSentRows = (importId: string) =>
  useQuery(neverSentRowsQueryOptions(importId));

export function useFindAddedNeverSentRows(importId: string) {
  const read = useAwaitedRead(readNeverSentRows);
  return async (asked: readonly string[]): Promise<string[]> => {
    try {
      const listed = new Set((await read(importId)).map(({id}) => id));
      return asked.filter((id) => !listed.has(id));
    } catch {
      return [];
    }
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
          {failsInPlace: true},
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
