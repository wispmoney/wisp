import {type QueryClient, useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankImportPreview, BankImportSummary} from '@wisp/contracts';

import {NetworkError, SessionChangedError, api, isAuthError} from '@/utils/api';

import type {PickedBankId} from '../utils/picked-bank';
import {
  bankImportsQueryOptions,
  invalidateAfterImportChange,
  storeImportSummary,
} from './use-bank-imports';

export type ImportFilesRequest = {
  files: readonly File[];
  accountChoices?: Record<string, string>;
  bankId?: PickedBankId;
};

type ImportRequest = ImportFilesRequest & {
  preview: Pick<BankImportPreview, 'dateFrom' | 'dateTo'>;
  lost?: LostImportError;
};

export class LostImportError extends Error {
  constructor(
    readonly reason: NetworkError,
    readonly importsBefore: ReadonlySet<string>,
    readonly mayHaveArrived: boolean,
  ) {
    super('The reply to an import was lost');
  }
}

export function dropForm({files, accountChoices, bankId}: ImportFilesRequest) {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  if (accountChoices) form.append('accountChoices', JSON.stringify(accountChoices));
  if (bankId) form.append('bankId', bankId);
  return form;
}

async function findArrived(
  queryClient: QueryClient,
  {files, bankId, preview}: ImportRequest,
  importsBefore: ReadonlySet<string>,
) {
  const {imports} = await queryClient.fetchQuery({
    ...bankImportsQueryOptions,
    networkMode: 'always',
    retry: false,
    staleTime: 0,
  });
  return imports.find(
    (summary) =>
      !importsBefore.has(summary.id) &&
      summary.filesCount === files.length &&
      summary.bankId === (bankId ?? null) &&
      summary.dateFrom === preview.dateFrom &&
      summary.dateTo === preview.dateTo,
  );
}

async function sendOnce(queryClient: QueryClient, request: ImportRequest) {
  const cached = queryClient.getQueryData(bankImportsQueryOptions.queryKey)?.imports ?? [];
  const before = request.lost?.importsBefore ?? new Set(cached.map(({id}) => id));
  const arrivedAfter = async (reason: NetworkError) => {
    try {
      return await findArrived(queryClient, request, before);
    } catch (error) {
      if (isAuthError(error) || error instanceof SessionChangedError) throw error;
      throw new LostImportError(reason, before, true);
    }
  };
  const arrived = request.lost && (await arrivedAfter(request.lost.reason));
  if (arrived) return arrived;
  try {
    return await api.post<BankImportSummary>('/bank-imports', dropForm(request), {
      failsInPlace: true,
    });
  } catch (error) {
    if (!(error instanceof NetworkError && error.sent)) throw error;
    const summary = await arrivedAfter(error);
    if (summary) return summary;
    throw new LostImportError(error, before, false);
  }
}

export function useImportFiles() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation({
    mutationFn: (request: ImportRequest) => sendOnce(queryClient, request),
    onSuccess: (summary) => {
      storeImportSummary(queryClient, summary);
      void invalidateAfterImportChange(queryClient);
    },
  });
  return {importFiles: mutateAsync, isPending};
}
