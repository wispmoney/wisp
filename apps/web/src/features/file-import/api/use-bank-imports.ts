import {type QueryClient, queryOptions, useQuery} from '@tanstack/react-query';
import type {BankImportList, BankImportSummary} from '@wisp/contracts';

import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {SessionChangedError, api, isAuthError} from '@/utils/api';
import {HttpError, NetworkError} from '@/utils/request-errors';
import {isRateLimited} from '@/utils/save-failure';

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

type KnownImports = BankImportList & {isOff?: true};
const SWITCHED_OFF: KnownImports = {imports: [], mapper: false, isOff: true};

async function readImports(): Promise<KnownImports> {
  try {
    return await readBankImports();
  } catch (error) {
    if (isImportSwitchedOff(error)) return SWITCHED_OFF;
    throw error;
  }
}

export const bankImportsQueryOptions = queryOptions({
  queryKey: bankQueryKeys.imports,
  queryFn: readImports,
  retry: (failureCount, error) =>
    !isAuthError(error) &&
    !(error instanceof SessionChangedError) &&
    !isRateLimited(error) &&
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
  const data = list?.isOff ? undefined : list?.imports;
  const state = importState(list, error);
  const mapper = list?.mapper ?? false;
  return {
    data,
    isPlaceholderData,
    error,
    isError,
    isFetching,
    fetchStatus,
    refetch,
    state,
    mapper,
  };
}

function importState(list: KnownImports | undefined, error: unknown): 'on' | 'off' | 'unknown' {
  if (error instanceof HttpError && isApiServerError(error.status, error.body)) return 'on';
  if (list) return list.isOff ? 'off' : 'on';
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
  queryClient.setQueryData<BankImportList>(
    bankQueryKeys.imports,
    (list) => list && {imports: update(list.imports), mapper: list.mapper},
  );
}
