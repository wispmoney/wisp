import {useIsMutating, useMutation} from '@tanstack/react-query';
import {INVALID_PASSWORD_CODE, type PasswordChangeRequest} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {api} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {SESSIONS_QUERY_KEY, TOKENS_QUERY_KEY} from './query-keys';

const CHANGE_PASSWORD_KEY = ['account', 'password'];

export const useChangePassword = () => {
  const writes = useWritesTo<void, PasswordChangeRequest>([
    {queryKey: CURRENT_ACCOUNT_KEY},
    {queryKey: SESSIONS_QUERY_KEY},
    {queryKey: TOKENS_QUERY_KEY},
  ]);
  const isPending = useIsMutating({mutationKey: CHANGE_PASSWORD_KEY}) > 0;
  const {mutateAsync: changePassword} = useMutation({
    ...writes,
    mutationKey: CHANGE_PASSWORD_KEY,
    gcTime: 0,
    meta: {savesChange: true},
    mutationFn: async (dto: PasswordChangeRequest) => {
      await api.post('/auth/change-password', dto, {
        expectUnauthorized: INVALID_PASSWORD_CODE,
        failsInPlace: true,
      });
    },
    onSuccess: (answer, sent, before) => {
      notice('Password changed.');
      return writes.onSuccess(answer, sent, before);
    },
  });

  return {changePassword, isPending};
};
