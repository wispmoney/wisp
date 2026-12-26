import {useMutation} from '@tanstack/react-query';
import type {SignUpResendRequest} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';

export const useResendVerificationEmail = () => {
  const {mutate: resendVerificationEmail, isPending} = useMutation<
    void,
    HttpError,
    SignUpResendRequest
  >({
    mutationFn: async (body) => {
      await api.post('/auth/signup/resend', body, {failsInPlace: true});
    },
  });

  return {resendVerificationEmail, isPending};
};
