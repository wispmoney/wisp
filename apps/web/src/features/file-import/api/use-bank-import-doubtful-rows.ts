import {queryOptions, useMutation, useQuery, useQueryClient} from '@tanstack/react-query';
import type {
  BankImportDecidedRow,
  BankImportDoubtfulRow,
  BankImportSummary,
  ResolveBankImportDoubtfulRowRequest,
} from '@wisp/contracts';
import {useCallback} from 'react';

import {api} from '@/utils/api';

import {
  bankImportQueryKeys,
  invalidateAfterImportChange,
  storeImportSummary,
} from './use-bank-imports';

const doubtfulRowsQueryOptions = (importId: string) =>
  queryOptions({
    queryKey: bankImportQueryKeys.doubtfulRows(importId),
    queryFn: () => api.get<BankImportDoubtfulRow[]>(`/bank-imports/${importId}/doubtful-rows`),
    staleTime: Infinity,
    gcTime: 0,
  });

const decidedRowsQueryOptions = (importId: string) =>
  queryOptions({
    queryKey: bankImportQueryKeys.decidedRows(importId),
    queryFn: () => api.get<BankImportDecidedRow[]>(`/bank-imports/${importId}/decided-rows`),
  });

const LONGEST_WAIT_FOR_MATCHES = 1000;

export function useMatchesInTime() {
  const queryClient = useQueryClient();
  return useCallback(
    (importId: string) =>
      Promise.race([
        queryClient.prefetchQuery({...decidedRowsQueryOptions(importId), retry: false}),
        new Promise<void>((resolve) => setTimeout(resolve, LONGEST_WAIT_FOR_MATCHES)),
      ]),
    [queryClient],
  );
}

export function useBankImportDoubtfulRows(importId: string) {
  return useQuery(doubtfulRowsQueryOptions(importId));
}

export function useBankImportDecidedRows(importId: string) {
  return useQuery(decidedRowsQueryOptions(importId));
}

export function useForgetAnsweredRows(importId: string) {
  const queryClient = useQueryClient();
  return (answered: ReadonlySet<string>) =>
    queryClient.setQueryData(doubtfulRowsQueryOptions(importId).queryKey, (rows) =>
      rows?.filter(({id}) => !answered.has(id)),
    );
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
    onSuccess: (summary) => {
      queryClient.removeQueries({queryKey: bankImportQueryKeys.decidedRows(summary.id)});
      storeImportSummary(queryClient, summary);
      void invalidateAfterImportChange(queryClient);
    },
  });
  return {resolveDoubtfulRow: mutateAsync};
}
