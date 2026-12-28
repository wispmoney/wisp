import {
  type QueryClient,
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

import {useAwaitedRead} from '@/hooks/use-awaited-read';
import {api} from '@/utils/api';

import {NEVER_SENT_KINDS, neverSentCount, rowsOfKind} from '../utils/never-sent-rows';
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

const addKey = (importId: string) => [...bankImportQueryKeys.neverSentRows(importId), 'add'];

export const useIsAddingNeverSentRows = (importId: string) =>
  useIsMutating({mutationKey: addKey(importId)}) > 0;

function storeRows(queryClient: QueryClient, importId: string, rows: BankImportNeverSentRow[]) {
  const {queryKey} = neverSentRowsQueryOptions(importId);
  if (queryClient.getQueryState(queryKey)) queryClient.setQueryData(queryKey, rows);
}

async function takeOffList(
  queryClient: QueryClient,
  summary: BankImportSummary,
  added: readonly string[],
) {
  const {queryKey} = neverSentRowsQueryOptions(summary.id);
  await queryClient.cancelQueries({queryKey});
  if (!queryClient.getQueryState(queryKey)) return;
  const gone = new Set(added);
  const left = queryClient.getQueryData(queryKey)?.filter(({id}) => !gone.has(id));
  const isWhole =
    left &&
    NEVER_SENT_KINDS.every(
      (kind) => rowsOfKind(left, kind).length === neverSentCount(summary, kind),
    );
  const rows = isWhole ? left : await readNeverSentRows(summary.id).catch(() => left);
  if (rows) storeRows(queryClient, summary.id, rows);
  else void queryClient.invalidateQueries({queryKey});
}

export function useRereadNeverSentRows(importId: string) {
  const queryClient = useQueryClient();
  const read = useAwaitedRead(readNeverSentRows);
  return async () => {
    try {
      const rows = await read(importId);
      await queryClient.cancelQueries({queryKey: neverSentRowsQueryOptions(importId).queryKey});
      storeRows(queryClient, importId, rows);
      return rows;
    } catch {
      return undefined;
    }
  };
}

export function useAddNeverSentRows(importId: string) {
  const queryClient = useQueryClient();
  const {mutateAsync} = useMutation({
    mutationKey: addKey(importId),
    mutationFn: async ({
      rowIds,
      onAdded,
    }: {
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
        await takeOffList(queryClient, summary, chunk);
      }
      return summary!;
    },
    onSettled: () => void invalidateAfterImportChange(queryClient),
  });
  return {addNeverSentRows: mutateAsync};
}
