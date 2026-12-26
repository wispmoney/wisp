import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankImportSummary} from '@wisp/contracts';

import {api} from '@/utils/api';

import type {PickedBankId} from '../utils/picked-bank';
import {invalidateAfterImportChange, storeImportSummary} from './use-bank-imports';

export type ImportFilesRequest = {
  files: readonly File[];
  accountChoices?: Record<string, string>;
  bankId?: PickedBankId;
};

export function dropForm({files, accountChoices, bankId}: ImportFilesRequest) {
  const form = new FormData();
  for (const file of files) form.append('files', file);
  if (accountChoices) form.append('accountChoices', JSON.stringify(accountChoices));
  if (bankId) form.append('bankId', bankId);
  return form;
}

export function useImportFiles() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation({
    mutationFn: (request: ImportFilesRequest) =>
      api.post<BankImportSummary>('/bank-imports', dropForm(request), {failsInPlace: true}),
    onSuccess: (summary) => {
      storeImportSummary(queryClient, summary);
      void invalidateAfterImportChange(queryClient);
    },
  });
  return {importFiles: mutateAsync, isPending};
}
