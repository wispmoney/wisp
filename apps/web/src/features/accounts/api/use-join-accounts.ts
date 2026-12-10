import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankAccountJoinRequest} from '@wisp/contracts';

import {invalidateAfterImportChange} from '@/features/file-import/api/use-bank-imports';
import {HttpError, api} from '@/utils/api';

import {JOIN_CANDIDATES_KEY} from './use-join-candidates';

export function useJoinAccounts() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<void, HttpError, BankAccountJoinRequest>({
    mutationFn: (body) =>
      api.post<void>('/bank-connections/join', body satisfies BankAccountJoinRequest),
    // A join moves rows and imports between accounts and removes the imported one.
    onSuccess: () =>
      Promise.all([
        queryClient.invalidateQueries({queryKey: JOIN_CANDIDATES_KEY}),
        invalidateAfterImportChange(queryClient),
      ]).then(() => undefined),
  });
  return {joinAccounts: mutateAsync, isPending};
}
