import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankConnectionRemoveRequest} from '@wisp/contracts';

import {invalidateAfterImportChange} from '@/features/banking/api/invalidate-after-import-change';
import {
  type BankRemoval,
  DELETE_BANK_CONNECTION_KEY,
} from '@/features/banking/api/running-bank-removal';
import {api} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';

export const useDeleteBankConnection = () => {
  const queryClient = useQueryClient();

  const {mutateAsync: deleteMutation, isPending} = useMutation<void, HttpError, BankRemoval>({
    mutationKey: DELETE_BANK_CONNECTION_KEY,
    meta: {savesChange: true},
    mutationFn: async ({connectionId, ...body}) => {
      await api.delete<void>(
        `/bank-connections/${connectionId}`,
        Object.keys(body).length > 0 ? (body satisfies BankConnectionRemoveRequest) : undefined,
      );
    },
    onSuccess: () => void invalidateAfterImportChange(queryClient),
  });

  const deleteBankConnection = (connectionId: string, removal: BankConnectionRemoveRequest = {}) =>
    deleteMutation({connectionId, ...removal});

  return {deleteBankConnection, isPending};
};
