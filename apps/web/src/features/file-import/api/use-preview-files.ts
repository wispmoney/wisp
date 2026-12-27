import {useMutation} from '@tanstack/react-query';
import type {BankImportPreview} from '@wisp/contracts';

import {api} from '@/utils/api';

import {type ImportFilesRequest, dropForm} from './use-import-files';

export function usePreviewFiles() {
  const {mutateAsync} = useMutation({
    mutationFn: (request: ImportFilesRequest) =>
      api.post<BankImportPreview>('/bank-imports/preview', dropForm(request), {failsInPlace: true}),
  });
  return {previewFiles: mutateAsync};
}
