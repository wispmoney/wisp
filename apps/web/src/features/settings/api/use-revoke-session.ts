import {useMutation, useQueryClient} from '@tanstack/react-query';
import {AUTH_ERROR_COPY, type Session} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {HttpError, api, errorCode} from '@/utils/api';
import {readAgainIfUnconfirmed} from '@/utils/unconfirmed-write';

import {SESSIONS_QUERY_KEY} from './query-keys';

const alreadyGone = (error: unknown) => errorCode(error, ['session_not_found']);

export const useRevokeSession = () => {
  const queryClient = useQueryClient();
  const readAgain = () => queryClient.invalidateQueries({queryKey: SESSIONS_QUERY_KEY});

  const {mutateAsync, isPending} = useMutation<void, HttpError, {id: Session['id']}>({
    mutationFn: async ({id}) => {
      await api.delete(`/auth/sessions/${id}`);
    },

    onSuccess: (_data, data) => {
      notice('Device logged out.');

      queryClient.setQueryData<Session[]>(SESSIONS_QUERY_KEY, (prevSessions) => {
        return prevSessions?.filter((session) => session.id !== data.id);
      });
    },
    onError: async (error) => {
      const refusal = alreadyGone(error);
      if (refusal) {
        const {title, description} = AUTH_ERROR_COPY[refusal];
        notice.failure(title, {description});
        await readAgain();
      }
      readAgainIfUnconfirmed(readAgain)(error);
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
