import {
  type MutationStatus,
  useMutation,
  useMutationState,
  useQueryClient,
} from '@tanstack/react-query';
import type {
  BankAccount,
  BankAccountRemoveRequest,
  BankConnection,
  UpdateBankAccountRequest,
} from '@wisp/contracts';

import {invalidateBankDerivedData} from '@/features/banking/api/invalidate-bank-derived-data';
import {bankQueryKeys} from '@/features/banking/api/query-keys';
import {HttpError, api} from '@/utils/api';

import {invalidateAfterImportChange} from './use-bank-imports';

type AccountRef = {connectionId: BankConnection['id']; accountId: BankAccount['id']};

export function useUpdateBankAccount({savesChange = true, failsInPlace = false} = {}) {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending, variables} = useMutation<
    BankAccount,
    HttpError,
    AccountRef & UpdateBankAccountRequest
  >({
    meta: {savesChange},
    mutationFn: ({connectionId, accountId, ...body}) =>
      api.patch<BankAccount>(
        `/bank-connections/${connectionId}/accounts/${accountId}`,
        body satisfies UpdateBankAccountRequest,
        {failsInPlace},
      ),
    onSuccess: async (account) => {
      queryClient.setQueryData<BankConnection[]>(bankQueryKeys.connections, (connections) =>
        connections?.map((connection) => ({
          ...connection,
          bankAccounts: connection.bankAccounts.map((existing) =>
            existing.id === account.id ? account : existing,
          ),
        })),
      );
      await Promise.all([
        queryClient.invalidateQueries({queryKey: bankQueryKeys.connections}),
        invalidateBankDerivedData(queryClient),
      ]);
    },
  });
  return {updateBankAccount: mutateAsync, isPending, variables};
}

const REMOVE_BANK_ACCOUNT_KEY = ['remove-bank-account'];

export const useIsAccountRemoval = (accountId: BankAccount['id'], status: MutationStatus) =>
  useMutationState({
    filters: {mutationKey: REMOVE_BANK_ACCOUNT_KEY, status},
    select: ({state}) => (state.variables as AccountRef | undefined)?.accountId,
  }).includes(accountId);

export function useRemoveBankAccount() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<void, HttpError, AccountRef>({
    mutationKey: REMOVE_BANK_ACCOUNT_KEY,
    meta: {savesChange: true},
    mutationFn: async ({connectionId, accountId}) => {
      await api.delete<void>(`/bank-connections/${connectionId}/accounts/${accountId}`, {
        confirmation: 'DELETE',
      } satisfies BankAccountRemoveRequest);
    },
    onSuccess: () => void invalidateAfterImportChange(queryClient),
  });
  return {removeBankAccount: mutateAsync, isPending};
}
