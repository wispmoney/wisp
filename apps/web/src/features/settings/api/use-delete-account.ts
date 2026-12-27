import {useMutation, useQueryClient} from '@tanstack/react-query';
import {type AccountDeleteRequest, INVALID_PASSWORD_CODE} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {signOut} from '@/query-client';
import {HttpError, api} from '@/utils/api';
import {readAgainIfUnconfirmed} from '@/utils/unconfirmed-write';

export const useDeleteAccount = () => {
  const queryClient = useQueryClient();
  const {mutateAsync: deleteAccount, isPending} = useMutation<
    void,
    HttpError,
    AccountDeleteRequest
  >({
    mutationFn: async (dto) => {
      await api.delete('/accounts/me', dto, {expectUnauthorized: INVALID_PASSWORD_CODE});
    },
    onSuccess: () => {
      signOut();
      notice('Account deleted.');
    },
    onError: readAgainIfUnconfirmed(() =>
      queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY}),
    ),
  });

  return {deleteAccount, isPending};
};
