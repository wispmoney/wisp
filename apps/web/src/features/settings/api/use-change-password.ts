import {useIsMutating, useMutation, useQueryClient} from '@tanstack/react-query';
import {INVALID_PASSWORD_CODE, type PasswordChangeRequest} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {HttpError, api} from '@/utils/api';
import {readAgainIfUnconfirmed} from '@/utils/unconfirmed-write';

const CHANGE_PASSWORD_KEY = ['account', 'password'];

export const useChangePassword = () => {
  const queryClient = useQueryClient();
  const readAgain = () => queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY});
  const isPending = useIsMutating({mutationKey: CHANGE_PASSWORD_KEY}) > 0;
  const {mutateAsync: changePassword} = useMutation<void, HttpError, PasswordChangeRequest>({
    mutationKey: CHANGE_PASSWORD_KEY,
    mutationFn: async (dto) => {
      await api.post('/auth/change-password', dto, {
        expectUnauthorized: INVALID_PASSWORD_CODE,
        failsInPlace: true,
      });
    },
    onSuccess: () => {
      notice('Password changed.');
      void readAgain();
    },
    onError: readAgainIfUnconfirmed(readAgain),
  });

  return {changePassword, isPending};
};
