import {useMutation, useQueryClient} from '@tanstack/react-query';

import {dropJoinUndo} from '@/features/banking/api/use-get-all-bank-connections';
import {invalidateAfterImportChange} from '@/features/file-import/api/use-bank-imports';
import {type HttpError, NetworkError, api} from '@/utils/api';

const send = (undoId: string) => api.post<void>(`/bank-connections/join/undo/${undoId}`);

export function useUndoJoin() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<void, HttpError, string>({
    meta: {savesChange: true},
    mutationFn: (undoId) =>
      send(undoId).catch((error: unknown) => {
        if (error instanceof NetworkError) return send(undoId);
        throw error;
      }),
    onSuccess: (_, undoId) => dropJoinUndo(queryClient, undoId),
    onSettled: () => invalidateAfterImportChange(queryClient),
  });
  return {undoJoin: mutateAsync, isPending};
}
