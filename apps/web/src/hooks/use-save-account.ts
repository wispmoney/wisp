import {type MutationScope, useMutation, useQueryClient} from '@tanstack/react-query';
import type {Account, AccountUpdateRequest} from '@wisp/contracts';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {api} from '@/utils/api';
import {type HttpError} from '@/utils/request-errors';
import {useWritesTo} from '@/utils/unconfirmed-write';

type SaveAccountOptions<Change> = {
  mutationKey?: string[];
  scope?: MutationScope;
  savesChange?: boolean;
  failsInPlace?: boolean;
  onSend?: () => void;
  onError?: (error: HttpError, sent: Change) => void;
};

export function useSaveAccount<Change extends AccountUpdateRequest = AccountUpdateRequest>({
  mutationKey,
  scope,
  savesChange = true,
  failsInPlace,
  onSend,
  onError,
}: SaveAccountOptions<Change> = {}) {
  const queryClient = useQueryClient();
  const writes = useWritesTo<Account>([{queryKey: CURRENT_ACCOUNT_KEY}], {
    stores: (account) => {
      queryClient.setQueryData(CURRENT_ACCOUNT_KEY, account);
    },
  });
  return useMutation({
    ...writes,
    mutationKey,
    scope,
    meta: {savesChange},
    mutationFn: (change: Change) => api.patch<Account>('/accounts/me', change, {failsInPlace}),
    onMutate: async () => {
      const before = await writes.onMutate();
      onSend?.();
      return before;
    },
    onError: (error: HttpError, sent, before) => {
      writes.onError(error, sent, before);
      onError?.(error, sent);
    },
  });
}
