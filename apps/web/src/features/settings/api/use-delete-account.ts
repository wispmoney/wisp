import {useMutation} from '@tanstack/react-query';
import {type AccountDeleteRequest, INVALID_PASSWORD_CODE} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {signOut} from '@/query-client';
import {HttpError, api} from '@/utils/api';

export const useDeleteAccount = () => {
  const {mutateAsync: deleteAccount, isPending} = useMutation<
    void,
    HttpError,
    AccountDeleteRequest
  >({
    mutationFn: async (dto) => {
      await api.delete('/accounts/me', dto, {expectUnauthorized: INVALID_PASSWORD_CODE});
    },
    onSuccess: () => {
      notice('Account deleted.');
      signOut();
    },
  });

  return {deleteAccount, isPending};
};
