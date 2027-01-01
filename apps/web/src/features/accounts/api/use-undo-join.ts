import {useMutation, useQueryClient} from '@tanstack/react-query';

import {invalidateAfterImportChange} from '@/features/banking/api/invalidate-after-import-change';
import {dropJoinUndo} from '@/features/banking/api/use-get-all-bank-connections';
import {api} from '@/utils/api';
import {type HttpError, NetworkError} from '@/utils/request-errors';

import {forgetJoin} from './use-join-accounts';

type JoinToUndo = {undoId: string; importedAccountId: string};

const send = (undoId: string) => api.post<void>(`/bank-connections/join/undo/${undoId}`);

export function useUndoJoin() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<void, HttpError, JoinToUndo>({
    meta: {savesChange: true},
    mutationFn: ({undoId}) =>
      send(undoId).catch((error: unknown) => {
        if (error instanceof NetworkError) return send(undoId);
        throw error;
      }),
    onSuccess: (_, {undoId, importedAccountId}) => {
      forgetJoin(queryClient, importedAccountId);
      dropJoinUndo(queryClient, undoId);
    },
    onSettled: () => invalidateAfterImportChange(queryClient),
  });
  return {undoJoin: mutateAsync, isPending};
}
