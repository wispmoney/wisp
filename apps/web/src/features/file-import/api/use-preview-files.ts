import {useMutation} from '@tanstack/react-query';
import type {BankImportPreview} from '@wisp/contracts';

import {api} from '@/utils/api';

import {type ImportFilesRequest, dropForm} from './use-import-files';

export function usePreviewFiles() {
  const {mutateAsync, reset} = useMutation({
    gcTime: 0,
    mutationFn: (request: ImportFilesRequest) =>
      api.post<BankImportPreview>('/bank-imports/preview', dropForm(request), {failsInPlace: true}),
  });
  // apps/web/docs/file-import.md, "File import screens": a file's rows stay only with its open check.
  const previewFiles = async (request: ImportFilesRequest) => {
    try {
      return await mutateAsync(request);
    } finally {
      reset();
    }
  };
  return {previewFiles};
}
