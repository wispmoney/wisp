import {useMutation, useQueryClient} from '@tanstack/react-query';
import {AUTH_ERROR_COPY, type Session} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {api, errorCode} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {SESSIONS_QUERY_KEY} from './query-keys';

const alreadyGone = (error: unknown) => errorCode(error, ['session_not_found']);

export const useRevokeSession = () => {
  const queryClient = useQueryClient();
  const writes = useWritesTo<void, Pick<Session, 'id'>>([{queryKey: SESSIONS_QUERY_KEY}], {
    stores: (_answer, {id}) => {
      notice('Device logged out.');

      queryClient.setQueryData<Session[]>(SESSIONS_QUERY_KEY, (prevSessions) => {
        return prevSessions?.filter((session) => session.id !== id);
      });
    },
  });

  const {mutateAsync, isPending} = useMutation({
    ...writes,
    meta: {savesChange: true},
    mutationFn: async ({id}: Pick<Session, 'id'>) => {
      await api.delete(`/auth/sessions/${id}`);
    },
    onError: async (error, sent, before) => {
      const refusal = alreadyGone(error);
      if (refusal) {
        const {title, description} = AUTH_ERROR_COPY[refusal];
        notice.failure(title, {description});
        await queryClient.invalidateQueries({queryKey: SESSIONS_QUERY_KEY});
      } else writes.onError(error, sent, before);
    },
  });

  const revokeSession = async (input: {id: Session['id']}) => {
    try {
      await mutateAsync(input);
    } catch (error) {
      if (alreadyGone(error)) return;
      throw error;
    }
  };

  return {revokeSession, isPending};
};
