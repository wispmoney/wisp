import {useMutation} from '@tanstack/react-query';
import type {PasswordResetVerifyRequest} from '@wisp/contracts';

import {api} from '@/utils/api';

export const usePasswordResetVerify = () =>
  useMutation({
    mutationFn: (dto: PasswordResetVerifyRequest) =>
      api.post<void>('/auth/reset-password/verify', dto, {failsInPlace: true}),
  });
