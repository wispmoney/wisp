import {useMutation} from '@tanstack/react-query';
import type {PasswordResetVerifyRequest} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';

export const usePasswordResetVerify = () => {
  const {
    mutateAsync: verifyPasswordReset,
    isPending,
    isSuccess,
    error,
  } = useMutation<void, HttpError, PasswordResetVerifyRequest>({
    mutationFn: async (dto: PasswordResetVerifyRequest) => {
      await api.post('/auth/reset-password/verify', dto);
    },
  });

  return {verifyPasswordReset, isPending, isSuccess, error};
};
