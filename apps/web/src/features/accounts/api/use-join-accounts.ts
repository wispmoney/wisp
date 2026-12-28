import {type QueryClient, useMutation, useQueryClient} from '@tanstack/react-query';
import type {BankAccountJoinRequest} from '@wisp/contracts';

import {invalidateAfterImportChange} from '@/features/file-import/api/use-bank-imports';
import {HttpError, api} from '@/utils/api';

import {JOIN_CANDIDATES_KEY} from './use-join-candidates';

export const refreshAfterJoin = (queryClient: QueryClient) =>
  Promise.all([
    queryClient.invalidateQueries({queryKey: JOIN_CANDIDATES_KEY}),
    invalidateAfterImportChange(queryClient),
  ]).then(() => undefined);

export function useJoinAccounts() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<void, HttpError, BankAccountJoinRequest>({
    meta: {savesChange: true},
    mutationFn: (body) =>
      api.post<void>('/bank-connections/join', body satisfies BankAccountJoinRequest),
    onSettled: () => refreshAfterJoin(queryClient),
  });
  return {joinAccounts: mutateAsync, isPending};
}
