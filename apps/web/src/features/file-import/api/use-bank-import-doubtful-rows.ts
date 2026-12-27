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
import {useEffect, useState} from 'react';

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

export function useBankImportDoubtfulRows(importId: string) {
  return useQuery(doubtfulRowsQueryOptions(importId));
}

const LONGEST_WAIT_FOR_MATCHES = 1000;

export function useBankImportDecidedRows(importId: string) {
  const read = useQuery(decidedRowsQueryOptions(importId));
  const [isLate, setLate] = useState(false);
  const isLoading = read.isPending && read.fetchStatus === 'fetching';
  useEffect(() => {
    if (!isLoading) return;
    const timer = window.setTimeout(() => setLate(true), LONGEST_WAIT_FOR_MATCHES);
    return () => window.clearTimeout(timer);
  }, [isLoading]);
  return {read, isLate, isAwaited: isLoading && !isLate};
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
