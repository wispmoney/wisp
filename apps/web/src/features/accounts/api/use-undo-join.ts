import {useMutation, useQueryClient} from '@tanstack/react-query';

import {invalidateAfterImportChange} from '@/features/file-import/api/use-bank-imports';
import {type HttpError, api} from '@/utils/api';


export function useUndoJoin() {
  const queryClient = useQueryClient();
  const {mutateAsync, isPending} = useMutation<void, HttpError, string>({
    meta: {savesChange: true},
    mutationFn: (undoId) => api.post<void>(`/bank-connections/join/undo/${undoId}`),
    onSettled: () => invalidateAfterImportChange(queryClient),
  });
  return {undoJoin: mutateAsync, isPending};
}
