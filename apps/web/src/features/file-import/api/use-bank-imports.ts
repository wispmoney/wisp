import {type QueryClient, queryOptions, useQuery} from '@tanstack/react-query';
import type {BankImportList, BankImportSummary} from '@wisp/contracts';

import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {HttpError, NetworkError, SessionChangedError, api, isAuthError} from '@/utils/api';

import {isApiServerError} from '../utils/import-availability';

export const bankImportQueryKeys = {
  root: ['bank-imports'] as const,
  doubtfulRows: (importId: string) => ['bank-imports', 'doubtful-rows', importId] as const,
  neverSentRows: (importId: string) => ['bank-imports', 'never-sent-rows', importId] as const,
  layouts: ['bank-imports', 'layouts'] as const,
};

const isImportSwitchedOff = (error: unknown) =>
  error instanceof HttpError && !(error instanceof NetworkError) && error.status === 404;

export const readBankImports = () => api.get<BankImportList>('/bank-imports');

export const bankImportsQueryOptions = queryOptions({
  queryKey: bankQueryKeys.imports,
  queryFn: readBankImports,
  retry: (failureCount, error) =>
    !isImportSwitchedOff(error) &&
    !isAuthError(error) &&
    !(error instanceof SessionChangedError) &&
    !(error instanceof HttpError && error.status === 429) &&
    failureCount < 3,
});

export function useBankImports() {
  const {
    data: list,
    isPlaceholderData,
    error,
    isError,
    isFetching,
    fetchStatus,
    refetch,
  } = useQuery(bankImportsQueryOptions);
  const data = list?.imports;
  const state = importState(data !== undefined, error);
  return {data, isPlaceholderData, error, isError, isFetching, fetchStatus, refetch, state};
}

function importState(loaded: boolean, error: unknown): 'on' | 'off' | 'unknown' {
  if (loaded) return 'on';
  if (isImportSwitchedOff(error)) return 'off';
  if (error instanceof HttpError && isApiServerError(error.status, error.body)) return 'on';
  return 'unknown';
}

export function storeImportSummary(queryClient: QueryClient, summary: BankImportSummary) {
  updateImports(queryClient, (imports) =>
    imports.some(({id}) => id === summary.id)
      ? imports.map((existing) => (existing.id === summary.id ? summary : existing))
      : [summary, ...imports],
  );
}

export function updateImports(
  queryClient: QueryClient,
  update: (imports: BankImportSummary[]) => BankImportSummary[],
) {
  queryClient.setQueryData<BankImportList>(bankQueryKeys.imports, (list) =>
    list ? {...list, imports: update(list.imports)} : list,
  );
}
