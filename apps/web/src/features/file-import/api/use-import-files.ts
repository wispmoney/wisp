import {type QueryClient, useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankImportSummary} from '@wisp/contracts';

import {HttpError, NetworkError, SessionChangedError, api, isAuthError} from '@/utils/api';

import {isApiServerError} from '../utils/import-availability';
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

type ImportRequest = ImportFilesRequest & {importId: string};

export class LostImportError extends Error {
  constructor(
    readonly reason: HttpError,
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

const isReplyLost = (error: unknown): error is HttpError => {
  if (error instanceof NetworkError) return error.sent;
  return (
    error instanceof HttpError && error.status >= 500 && !isApiServerError(error.status, error.body)
  );
};

async function findImport(queryClient: QueryClient, importId: string, reason: HttpError) {
  try {
    const {imports} = await queryClient.fetchQuery({
      ...bankImportsQueryOptions,
      networkMode: 'always',
      retry: false,
      staleTime: 0,
    });
    return imports.find(({id}) => id === importId);
  } catch (error) {
    if (isAuthError(error) || error instanceof SessionChangedError) throw error;
    throw new LostImportError(reason, true);
  }
}

async function sendImport(queryClient: QueryClient, {importId, ...request}: ImportRequest) {
  const form = dropForm(request);
  form.append('importId', importId);
  try {
    return await api.post<BankImportSummary>('/bank-imports', form, {failsInPlace: true});
  } catch (error) {
    if (!isReplyLost(error)) throw error;
    const arrived = await findImport(queryClient, importId, error);
    if (arrived) return arrived;
    throw new LostImportError(error, error.status === 504);
  }
}

export function useImportFiles() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation({
    mutationFn: (request: ImportRequest) => sendImport(queryClient, request),
    onSuccess: (summary) => {
      storeImportSummary(queryClient, summary);
      void invalidateAfterImportChange(queryClient);
    },
  });
  return {importFiles: mutateAsync, isPending};
}
