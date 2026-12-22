import {useMutation} from '@tanstack/react-query';
import type {PasswordResetRequest} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';

export const usePasswordResetRequest = () => {
  const {
    mutateAsync: requestPasswordReset,
    isPending,
    isSuccess,
    reset,
  } = useMutation<void, HttpError, PasswordResetRequest>({
    mutationFn: async (dto: PasswordResetRequest) => {
      await api.post('/auth/reset-password/request', dto);
    },
  });

  return {requestPasswordReset, isPending, isSuccess, reset};
};
