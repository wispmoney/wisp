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

export function useAddNeverSentRows(importId: string) {
  const queryClient = useQueryClient();
  const {queryKey} = neverSentRowsQueryOptions(importId);
  const {mutateAsync} = useMutation({
    mutationKey: addKey(importId),
    onMutate: () => queryClient.cancelQueries({queryKey}),
    mutationFn: async ({
      rowIds,
      onAdded,
    }: {
      rowIds: string[];
      onAdded: (rowIds: string[]) => void;
    }) => {
      for (let start = 0; start < rowIds.length; start += BANK_IMPORT_MAX_ROWS_PER_ADD) {
        const chunk = rowIds.slice(start, start + BANK_IMPORT_MAX_ROWS_PER_ADD);
        const summary = await api.post<BankImportSummary>(
          `/bank-imports/${importId}/never-sent-rows/add`,
          {rowIds: chunk} satisfies AddBankImportNeverSentRowsRequest,
          {failsInPlace: true},
        );
        const added = new Set(chunk);
        queryClient.setQueryData(queryKey, (rows) => rows?.filter(({id}) => !added.has(id)));
        storeImportSummary(queryClient, summary);
        onAdded(chunk);
      }
    },
    onSettled: async () => {
      void invalidateAfterImportChange(queryClient);
      await queryClient.cancelQueries({queryKey});
      const reading = queryClient.invalidateQueries({queryKey});
      if (queryClient.getQueryState(queryKey)?.fetchStatus !== 'paused') await reading;
    },
  });
  const rowsOnServer = () => {
    const state = queryClient.getQueryState(queryKey);
    return state?.isInvalidated ? undefined : state?.data;
  };
  return {addNeverSentRows: mutateAsync, rowsOnServer};
}
