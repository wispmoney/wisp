import {useMutation} from '@tanstack/react-query';
import type {SignUpResendRequest} from '@wisp/contracts';
import {toast} from 'sonner';

import {HttpError, api} from '@/utils/api';

export const useResendVerificationEmail = () => {
  const {mutateAsync: resendVerificationEmail, isPending} = useMutation<
    void,
    HttpError,
    SignUpResendRequest
  >({
    mutationFn: async (body) => {
      await api.post('/auth/signup/resend', body);
    },
    onSuccess: (_data, {email}) => {
      toast.success('New verification email sent', {description: `Check your inbox at ${email}.`});
    },
  });

  return {resendVerificationEmail, isPending};
};
