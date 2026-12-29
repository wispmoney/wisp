import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankAccountJoinRequest} from '@wisp/contracts';

import {invalidateAfterImportChange} from '@/features/banking/api/invalidate-after-import-change';
import {HttpError, api} from '@/utils/api';

export function useJoinAccounts() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<void, HttpError, BankAccountJoinRequest>({
    meta: {savesChange: true},
    mutationFn: (body) =>
      api.post<void>('/bank-connections/join', body satisfies BankAccountJoinRequest),
    onSettled: () => invalidateAfterImportChange(queryClient),
  });
  return {joinAccounts: mutateAsync, isPending};
}
