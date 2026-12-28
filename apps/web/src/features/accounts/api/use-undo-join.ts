import {useMutation, useQueryClient} from '@tanstack/react-query';

import {type HttpError, api} from '@/utils/api';

import {refreshAfterJoin} from './use-join-accounts';

export function useUndoJoin() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<void, HttpError, string>({
    meta: {savesChange: true},
    mutationFn: (undoId) => api.post<void>(`/bank-connections/join/undo/${undoId}`),
    onSettled: () => refreshAfterJoin(queryClient),
  });
  return {undoJoin: mutateAsync, isPending};
}
