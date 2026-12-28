import {useIsMutating, useMutation, useQueryClient} from '@tanstack/react-query';
import type {Session} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {api} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {SESSIONS_QUERY_KEY} from './query-keys';

const LOG_OUT_OTHERS_KEY = ['sessions', 'log-out-others'];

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
  const isPending = useIsMutating({mutationKey: LOG_OUT_OTHERS_KEY}) > 0;
  const {mutateAsync} = useMutation({
    ...writes,
    mutationKey: LOG_OUT_OTHERS_KEY,
    meta: {savesChange: true},
    mutationFn: async () => {
      await api.delete('/auth/sessions', undefined, {failsInPlace: true});
    },
  });

  return {revokeAllSessions: mutateAsync, isPending};
};
