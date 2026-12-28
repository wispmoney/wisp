import {useMutation} from '@tanstack/react-query';
import type {SignUpResendRequest} from '@wisp/contracts';

import {api} from '@/utils/api';

export const useResendVerificationEmail = () =>
  useMutation({
    mutationFn: (body: SignUpResendRequest) =>
      api.post<void>('/auth/signup/resend', body, {failsInPlace: true}),
  });
