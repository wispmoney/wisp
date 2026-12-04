import {useMutation} from '@tanstack/react-query';
import type {MessageResponse, SignUpResendRequest} from '@wisp/contracts';
import {toast} from 'sonner';

import {HttpError, api} from '@/utils/api';

export const useResendVerificationEmail = () => {
  const {mutateAsync: resendVerificationEmail, isPending} = useMutation<
    MessageResponse,
    HttpError,
    SignUpResendRequest
  >({
    mutationFn: (body) => api.post<MessageResponse>('/auth/signup/resend', body),
    onSuccess: (_reply, {email}) => {
      toast.success('New verification email sent', {description: `Check your inbox at ${email}.`});
    },
  });

  return {resendVerificationEmail, isPending};
};
