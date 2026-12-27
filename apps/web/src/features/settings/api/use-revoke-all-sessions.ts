import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {Session} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {HttpError, api} from '@/utils/api';
import {readAgainIfUnconfirmed} from '@/utils/unconfirmed-write';

import {SESSIONS_QUERY_KEY} from './query-keys';

export const useRevokeAllSessions = () => {
  const queryClient = useQueryClient();

  const {mutateAsync, isPending} = useMutation<void, HttpError, void>({
    mutationFn: async () => {
      await api.delete(`/auth/sessions`);
    },

    onSuccess: () => {
      notice('Other devices logged out.');

      queryClient.setQueryData<Session[]>(SESSIONS_QUERY_KEY, (prevSessions) => {
        return prevSessions?.filter((session) => session.isCurrent === true);
      });
    },
    onError: readAgainIfUnconfirmed(() =>
      queryClient.invalidateQueries({queryKey: SESSIONS_QUERY_KEY}),
    ),
  });

  return {revokeAllSessions: mutateAsync, isPending};
};
