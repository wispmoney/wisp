import {useMutation, useQueryClient} from '@tanstack/react-query';

import {invalidateAfterImportChange} from '@/features/banking/api/invalidate-after-import-change';
import {dropJoinUndo} from '@/features/banking/api/use-get-all-bank-connections';
import {type HttpError, NetworkError, api} from '@/utils/api';

export type JoinToUndo = {undoId: string; importedAccountId: string};

export const UNDO_JOIN_KEY = ['undo-join'];

const send = (undoId: string) => api.post<void>(`/bank-connections/join/undo/${undoId}`);

export function useUndoJoin() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<void, HttpError, JoinToUndo>({
    mutationKey: UNDO_JOIN_KEY,
    gcTime: Infinity,
    meta: {savesChange: true},
    mutationFn: ({undoId}) =>
      send(undoId).catch((error: unknown) => {
        if (error instanceof NetworkError) return send(undoId);
        throw error;
      }),
    onSuccess: (_, {undoId}) => dropJoinUndo(queryClient, undoId),
    onSettled: () => invalidateAfterImportChange(queryClient),
  });
  const undoJoin = (join: JoinToUndo) =>
    mutateAsync(join).catch((error: unknown) => {
      const sent = queryClient.getMutationCache();
      for (const failed of sent.findAll({mutationKey: UNDO_JOIN_KEY, status: 'error'}))
        sent.remove(failed);
      throw error;
    });
  return {undoJoin, isPending};
}
