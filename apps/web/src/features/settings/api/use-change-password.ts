import {useIsMutating, useMutation, useQueryClient} from '@tanstack/react-query';
import type {PasswordChangeRequest} from '@wisp/contracts';
import {toast} from 'sonner';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {HttpError, INVALID_PASSWORD_MESSAGE, api} from '@/utils/api';

const CHANGE_PASSWORD_KEY = ['account', 'password'];

/** Pending counts a change from a form closed while it ran, so one opened again waits for it. */
export const useChangePassword = () => {
  const queryClient = useQueryClient();
  const isPending = useIsMutating({mutationKey: CHANGE_PASSWORD_KEY}) > 0;
  const {mutateAsync: changePassword} = useMutation<void, HttpError, PasswordChangeRequest>({
    mutationKey: CHANGE_PASSWORD_KEY,
    mutationFn: async (dto) => {
      await api.post('/auth/change-password', dto, {expectUnauthorized: INVALID_PASSWORD_MESSAGE});
    },
    onSuccess: () => {
      toast.success('Password changed.');
      void queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY});
    },
  });

  return {changePassword, isPending};
};
