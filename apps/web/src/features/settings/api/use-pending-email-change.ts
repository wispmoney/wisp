import {queryOptions, useMutation, useQueryClient} from '@tanstack/react-query';
import type {PendingEmailChange} from '@wisp/contracts';

import {api} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {PENDING_EMAIL_QUERY_KEY} from './query-keys';

const msUntil = (moment: string) => Date.parse(moment) - Date.now();

export const pendingEmailQuery = queryOptions({
  queryKey: PENDING_EMAIL_QUERY_KEY,
  queryFn: () => api.get<PendingEmailChange>('/auth/change-email'),
  select: ({pending}) => (pending && msUntil(pending.expiresAt) > 0 ? pending : null),
  refetchInterval: ({state}) => {
    const left = state.data?.pending ? msUntil(state.data.pending.expiresAt) : 0;
    return left > 0 && left;
  },
  retry: 1,
});

export const CANCEL_EMAIL_CHANGE_FAILED = "Couldn't cancel the change. Try again.";

export function useCancelEmailChange() {
  const queryClient = useQueryClient();
  const writes = useWritesTo<void, void>([{queryKey: PENDING_EMAIL_QUERY_KEY}], {
    stores: () =>
      queryClient.setQueryData<PendingEmailChange>(PENDING_EMAIL_QUERY_KEY, {pending: null}),
  });
  const {mutateAsync: cancelEmailChange, isPending} = useMutation({
    ...writes,
    meta: {savesChange: true},
    mutationFn: async () => {
      await api.delete('/auth/change-email', undefined, {failsInPlace: true});
    },
  });
  return {cancelEmailChange, isPending};
}
