import {
  type QueryClient,
  queryOptions,
  useMutation,
  useQuery,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  BankImportDecidedRow,
  BankImportDoubtfulRow,
  BankImportSummary,
  ResolveBankImportDoubtfulRowRequest,
} from '@wisp/contracts';

import {invalidateAfterImportChange} from '@/features/banking/api/invalidate-after-import-change';
import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {useAwaitedRead} from '@/hooks/use-awaited-read';
import {api, errorCode} from '@/utils/api';

import {bankImportQueryKeys, storeImportSummary} from './use-bank-imports';

const readDoubtfulRows = (importId: string) =>
  api.get<BankImportDoubtfulRow[]>(`/bank-imports/${importId}/doubtful-rows`);

const doubtfulRowsQueryOptions = (importId: string) =>
  queryOptions({
    queryKey: bankImportQueryKeys.doubtfulRows(importId),
    queryFn: () => readDoubtfulRows(importId),
    staleTime: Infinity,
    gcTime: 0,
  });

const decidedRowsQueryOptions = (importId: string) =>
  queryOptions({
    queryKey: bankQueryKeys.decidedRows(importId),
    queryFn: () => api.get<BankImportDecidedRow[]>(`/bank-imports/${importId}/decided-rows`),
  });

export function useBankImportDoubtfulRows(importId: string) {
  return useQuery(doubtfulRowsQueryOptions(importId));
}

export function useBankImportDecidedRows(importId: string) {
  return useQuery(decidedRowsQueryOptions(importId));
}

export function startWithoutAnswers(queryClient: QueryClient, importId: string) {
  queryClient.setQueryData(decidedRowsQueryOptions(importId).queryKey, []);
}

export function useForgetAnsweredRows(importId: string) {
  const queryClient = useQueryClient();
  return (answered: ReadonlySet<string>) =>
    queryClient.setQueryData(doubtfulRowsQueryOptions(importId).queryKey, (rows) =>
      rows?.filter(({id}) => !answered.has(id)),
    );
}

export function useDropRefusedMatches(importId: string) {
  const queryClient = useQueryClient();
  return (refused: ReadonlyMap<string, string>) =>
    queryClient.setQueryData(doubtfulRowsQueryOptions(importId).queryKey, (rows) =>
      rows?.map((row) => ({
        ...row,
        candidates: row.candidates.filter(({id}) => id !== refused.get(row.id)),
      })),
    );
}

export function useRereadDoubtfulRows(importId: string) {
  const queryClient = useQueryClient();
  const read = useAwaitedRead(readDoubtfulRows);
  return async (kept: ReadonlySet<string>) => {
    let fresh: BankImportDoubtfulRow[];
    try {
      fresh = await read(importId);
    } catch {
      return;
    }
    const byId = new Map(fresh.map((row) => [row.id, row]));
    queryClient.setQueryData(doubtfulRowsQueryOptions(importId).queryKey, (rows) =>
      rows?.flatMap((row) => byId.get(row.id) ?? (kept.has(row.id) ? [row] : [])),
    );
  };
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
        {failsInPlace: true},
      ),
    onSuccess: (summary) => storeImportSummary(queryClient, summary),
    onSettled: (_, error, {importId}) => {
      if (error && !errorCode(error, ['row_answered'])) return;
      queryClient.removeQueries({queryKey: bankQueryKeys.decidedRows(importId)});
      void invalidateAfterImportChange(queryClient);
    },
  });
  return {resolveDoubtfulRow: mutateAsync};
}
