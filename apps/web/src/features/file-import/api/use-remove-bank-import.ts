import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankImportList} from '@wisp/contracts';

import {invalidateAfterImportChange} from '@/features/banking/api/invalidate-after-import-change';
import {api} from '@/utils/api';
import {readAfterLostAnswer} from '@/utils/unconfirmed-write';

import {readBankImports, updateImports} from './use-bank-imports';

export function useRemoveBankImport() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation({
    meta: {savesChange: true},
    mutationFn: async (importId: string) => {
      try {
        await api.delete<null>(`/bank-imports/${importId}`, undefined, {failsInPlace: true});
      } catch (error) {
        const isGone = ({imports}: BankImportList) => imports.every(({id}) => id !== importId);
        const list = await readAfterLostAnswer(error, readBankImports, isGone);
        if (!isGone(list)) throw new Error('The import was not deleted.');
      }
    },
    onSuccess: (_, importId) => {
      updateImports(queryClient, (imports) => imports.filter((summary) => summary.id !== importId));
    },
    onSettled: () => invalidateAfterImportChange(queryClient),
  });
  return {removeBankImport: mutateAsync, isPending};
}
