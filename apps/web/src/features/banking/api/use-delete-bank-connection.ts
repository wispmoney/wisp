import {useMutation, useMutationState, useQueryClient} from '@tanstack/react-query';
import type {BankConnectionRemoveRequest} from '@wisp/contracts';

import {dashboardQueryKeys} from '@/features/banking/api/aggregate-query-keys';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {HttpError, api} from '@/utils/api';

import {bankQueryKeys} from './query-keys';

export const DELETE_BANK_CONNECTION_KEY = ['delete-bank-connection'];

type BankRemoval = {connectionId: string} & BankConnectionRemoveRequest;

export const useRunningBankRemoval = (connectionId: string) =>
  useMutationState({
    filters: {mutationKey: DELETE_BANK_CONNECTION_KEY, status: 'pending'},
    select: ({state}) => state.variables as BankRemoval | undefined,
  }).find((removal) => removal?.connectionId === connectionId);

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
    onSuccess: async () => {
      await Promise.all([
        queryClient.invalidateQueries({queryKey: bankQueryKeys.connections}),
        queryClient.invalidateQueries({queryKey: dashboardQueryKeys.root}),
        queryClient.invalidateQueries({queryKey: bankQueryKeys.reportingCurrency}),
        queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY}),
      ]);
    },
  });

  const deleteBankConnection = (connectionId: string, removal: BankConnectionRemoveRequest = {}) =>
    deleteMutation({connectionId, ...removal});

  return {deleteBankConnection, isPending};
};
