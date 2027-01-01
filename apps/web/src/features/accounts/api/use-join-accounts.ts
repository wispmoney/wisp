import {type QueryClient, useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankAccountJoinRequest} from '@wisp/contracts';

import {invalidateAfterImportChange} from '@/features/banking/api/invalidate-after-import-change';
import {api} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';

export const JOIN_ACCOUNTS_KEY = ['join-accounts'];

export function forgetJoin(queryClient: QueryClient, undoneAccountId: string) {
  for (const sent of queryClient.getMutationCache().findAll({mutationKey: JOIN_ACCOUNTS_KEY})) {
    const request = sent.state.variables as BankAccountJoinRequest | undefined;
    const join = request?.join.filter((pair) => pair.importedAccountId !== undoneAccountId);
    sent.state = {...sent.state, variables: request && {...request, join}};
  }
}

export function useJoinAccounts() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<void, HttpError, BankAccountJoinRequest>({
    mutationKey: JOIN_ACCOUNTS_KEY,
    meta: {savesChange: true},
    mutationFn: (body) =>
      api.post<void>('/bank-connections/join', body satisfies BankAccountJoinRequest),
    onSettled: () => invalidateAfterImportChange(queryClient),
  });
  return {joinAccounts: mutateAsync, isPending};
}
