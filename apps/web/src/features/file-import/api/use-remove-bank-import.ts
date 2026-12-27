import {useMutation, useQueryClient} from '@tanstack/react-query';

import {api} from '@/utils/api';

import {invalidateAfterImportChange, updateImports} from './use-bank-imports';

export function useRemoveBankImport() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation({
    meta: {savesChange: true},
    mutationFn: (importId: string) =>
      api.delete<null>(`/bank-imports/${importId}`, undefined, {failsInPlace: true}),
    onSuccess: (_, importId) => {
      updateImports(queryClient, (imports) => imports.filter((summary) => summary.id !== importId));
    },
    onSettled: () => invalidateAfterImportChange(queryClient),
  });
  return {removeBankImport: mutateAsync, isPending};
}
