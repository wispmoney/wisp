import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankImportSummary} from '@wisp/contracts';

import {invalidateAfterImportChange} from '@/features/banking/api/invalidate-after-import-change';
import {SessionChangedError, api, isAuthError} from '@/utils/api';
import {HttpError, NetworkError} from '@/utils/request-errors';

import {isApiServerError} from '../utils/import-availability';
import type {PickedBankId} from '../utils/picked-bank';
import {provesNothingSaved} from '../utils/refusal-copy';
import {startWithoutAnswers} from './use-bank-import-doubtful-rows';
import {storeImportSummary} from './use-bank-imports';

export type ImportFilesRequest = {
  files: readonly File[];
  accountChoices?: Record<string, string>;
  bankId?: PickedBankId;
};

type ImportRequest = ImportFilesRequest & {importId: string; mayHaveArrived?: boolean};

export class LostImportError extends Error {
  constructor(readonly reason: unknown) {
    super('Whether an import arrived is not known');
  }
}

export function dropForm({files, accountChoices, bankId}: ImportFilesRequest) {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  if (accountChoices) form.append('accountChoices', JSON.stringify(accountChoices));
  if (bankId) form.append('bankId', bankId);
  return form;
}

function isReplyLost(error: unknown) {
  if (error instanceof SessionChangedError) return false;
  if (error instanceof NetworkError) return error.sent;
  return (
    !(error instanceof HttpError) ||
    (error.status >= 500 && !isApiServerError(error.status, error.body))
  );
}

const settlesIt = (error: unknown) =>
  error instanceof SessionChangedError || isAuthError(error) || provesNothingSaved(error);

async function sendImport({importId, mayHaveArrived = false, ...request}: ImportRequest) {
  const form = dropForm(request);
  form.append('importId', importId);
  const send = () => api.post<BankImportSummary>('/bank-imports', form, {failsInPlace: true});
  try {
    return await send().catch((error: unknown) => {
      if (!isReplyLost(error)) throw error;
      mayHaveArrived = true;
      return send();
    });
  } catch (error) {
    if (!mayHaveArrived || settlesIt(error)) throw error;
    throw new LostImportError(error);
  }
}

export function useImportFiles() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation({
    mutationFn: sendImport,
    onSuccess: (summary) => {
      storeImportSummary(queryClient, summary);
      startWithoutAnswers(queryClient, summary.id);
      void invalidateAfterImportChange(queryClient);
    },
  });
  return {importFiles: mutateAsync, isPending};
}
