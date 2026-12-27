import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {Session} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {api} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {SESSIONS_QUERY_KEY} from './query-keys';

export const useRevokeAllSessions = () => {
  const queryClient = useQueryClient();

  const writes = useWritesTo<void, void>([{queryKey: SESSIONS_QUERY_KEY}], {
    stores: () => {
      notice('Other devices logged out.');

      queryClient.setQueryData<Session[]>(SESSIONS_QUERY_KEY, (prevSessions) => {
        return prevSessions?.filter((session) => session.isCurrent === true);
      });
    },
  });
  const {mutateAsync, isPending} = useMutation({
    ...writes,
    meta: {savesChange: true},
    mutationFn: async () => {
      await api.delete(`/auth/sessions`);
    },
  });

  return {revokeAllSessions: mutateAsync, isPending};
};
