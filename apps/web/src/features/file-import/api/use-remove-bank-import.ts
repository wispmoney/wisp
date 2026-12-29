import {useMutation, useQueryClient} from '@tanstack/react-query';

import {invalidateAfterImportChange} from '@/features/banking/api/invalidate-after-import-change';
import {api} from '@/utils/api';
import {sendOrFind} from '@/utils/unconfirmed-write';

import {readBankImports, updateImports} from './use-bank-imports';

export function useRemoveBankImport() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation({
    meta: {savesChange: true},
    mutationFn: (importId: string) =>
      sendOrFind(
        queryClient,
        () => api.delete<null>(`/bank-imports/${importId}`, undefined, {failsInPlace: true}),
        async () => {
          const {imports} = await readBankImports();
          return imports.some(({id}) => id === importId) ? undefined : null;
        },
      ),
    onSuccess: (_, importId) => {
      updateImports(queryClient, (imports) => imports.filter((summary) => summary.id !== importId));
    },
    onSettled: () => invalidateAfterImportChange(queryClient),
  });
  return {removeBankImport: mutateAsync, isPending};
}
