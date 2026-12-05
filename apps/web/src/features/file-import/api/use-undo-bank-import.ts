import {useMutation, useQueryClient} from '@tanstack/react-query';

import {api} from '@/utils/api';

import {invalidateAfterImportChange, updateImports} from './use-bank-imports';

/**
 * Undoes an import: the API deletes the import, the rows it still owns and any account it created that is left empty.
 */
export function useUndoBankImport() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation({
    mutationFn: (importId: string) => api.delete<null>(`/bank-imports/${importId}`),
    onSuccess: (_, importId) => {
      updateImports(queryClient, (imports) => imports.filter((summary) => summary.id !== importId));
    },
    onSettled: () => invalidateAfterImportChange(queryClient),
  });
  return {undoBankImport: mutateAsync, isPending};
}
