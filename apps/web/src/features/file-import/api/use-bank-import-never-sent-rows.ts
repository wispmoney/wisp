import {
  queryOptions,
  useIsMutating,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import {
  type AddBankImportNeverSentRowsRequest,
  BANK_IMPORT_MAX_ROWS_PER_ADD,
  type BankImportNeverSentRow,
  type BankImportSummary,
} from '@wisp/contracts';

import {api} from '@/utils/api';
import {isUnconfirmed} from '@/utils/unconfirmed-write';

import {
  bankImportQueryKeys,
  invalidateAfterImportChange,
  storeImportSummary,
} from './use-bank-imports';

const neverSentRowsQueryOptions = (importId: string) =>
  queryOptions({
    queryKey: bankImportQueryKeys.neverSentRows(importId),
    queryFn: () => api.get<BankImportNeverSentRow[]>(`/bank-imports/${importId}/never-sent-rows`),
    staleTime: Infinity,
    gcTime: 0,
  });

export const useBankImportNeverSentRows = (importId: string) =>
  useQuery(neverSentRowsQueryOptions(importId));

const addKey = (importId: string) => [...bankImportQueryKeys.neverSentRows(importId), 'add'];

export const useIsAddingNeverSentRows = (importId: string) =>
  useIsMutating({mutationKey: addKey(importId)}) > 0;

async function addRows(importId: string, rowIds: string[]) {
  const path = `/bank-imports/${importId}/never-sent-rows` as const;
  try {
    return await api.post<BankImportSummary>(
      `${path}/add`,
      {rowIds} satisfies AddBankImportNeverSentRowsRequest,
      {failsInPlace: true},
    );
  } catch (error) {
    if (!isUnconfirmed(error)) throw error;
    const left = await api.get<BankImportNeverSentRow[]>(path).catch(() => {
      throw error;
    });
    if (left.some(({id}) => rowIds.includes(id))) throw new Error('The rows were not added.');
    return undefined;
  }
}

export function useAddNeverSentRows(importId: string) {
  const queryClient = useQueryClient();
  const {queryKey} = neverSentRowsQueryOptions(importId);
  const {mutateAsync} = useMutation({
    mutationKey: addKey(importId),
    onMutate: () => queryClient.cancelQueries({queryKey}),
    mutationFn: async ({rowIds, onAdded}: {rowIds: string[]; onAdded: (count: number) => void}) => {
      let summary: BankImportSummary | undefined;
      for (let start = 0; start < rowIds.length; start += BANK_IMPORT_MAX_ROWS_PER_ADD) {
        const chunk = rowIds.slice(start, start + BANK_IMPORT_MAX_ROWS_PER_ADD);
        summary = await addRows(importId, chunk);
        const added = new Set(chunk);
        queryClient.setQueryData(queryKey, (rows) => rows?.filter(({id}) => !added.has(id)));
        if (summary) storeImportSummary(queryClient, summary);
        onAdded(chunk.length);
      }
      return summary;
    },
    onSettled: async () => {
      void invalidateAfterImportChange(queryClient);
      await queryClient.cancelQueries({queryKey});
      void queryClient.invalidateQueries({queryKey});
    },
  });
  return {addNeverSentRows: mutateAsync};
}
