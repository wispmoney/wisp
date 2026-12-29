import {type QueryClient, queryOptions, useQuery} from '@tanstack/react-query';
import type {BankImportList, BankImportSummary} from '@wisp/contracts';

import {IMPORT_REMINDERS_KEY} from '@/features/banking/api/import-reminders';
import {invalidateBankDerivedData} from '@/features/banking/api/invalidate-bank-derived-data';
import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {HttpError, NetworkError, SessionChangedError, api, isAuthError} from '@/utils/api';
import {isRateLimited} from '@/utils/save-failure';

import {isApiServerError} from '../utils/import-availability';

export const bankImportQueryKeys = {
  root: ['bank-imports'] as const,
  list: ['bank-imports', 'list'] as const,
  doubtfulRows: (importId: string) => ['bank-imports', 'doubtful-rows', importId] as const,
  neverSentRows: (importId: string) => ['bank-imports', 'never-sent-rows', importId] as const,
  layouts: ['bank-imports', 'layouts'] as const,
};

const isImportSwitchedOff = (error: unknown) =>
  error instanceof HttpError && !(error instanceof NetworkError) && error.status === 404;

type KnownImports = BankImportList & {isOff?: true};
const SWITCHED_OFF: KnownImports = {imports: [], mapper: false, isOff: true};

async function readImports(): Promise<KnownImports> {
  try {
    return await api.get<BankImportList>('/bank-imports');
  } catch (error) {
    if (isImportSwitchedOff(error)) return SWITCHED_OFF;
    throw error;
  }
}

export const bankImportsQueryOptions = queryOptions({
  queryKey: bankImportQueryKeys.list,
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
  if (list) return list.isOff ? 'off' : 'on';
  if (error instanceof HttpError && isApiServerError(error.status, error.body)) return 'on';
  return 'unknown';
}

export function invalidateAfterImportChange(queryClient: QueryClient) {
  return Promise.all([
    queryClient.invalidateQueries({queryKey: bankQueryKeys.connections}),
    queryClient.invalidateQueries({queryKey: bankImportQueryKeys.list}),
    queryClient.invalidateQueries({queryKey: bankQueryKeys.joinCandidates}),
    queryClient.invalidateQueries({queryKey: IMPORT_REMINDERS_KEY}),
    queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY}),
    invalidateBankDerivedData(queryClient),
  ]);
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
  queryClient.setQueryData<BankImportList>(bankImportQueryKeys.list, (list) =>
    list ? {...list, imports: update(list.imports)} : list,
  );
}
