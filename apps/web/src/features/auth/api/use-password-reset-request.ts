import {useMutation} from '@tanstack/react-query';
import type {PasswordResetRequest} from '@wisp/contracts';

import {api} from '@/utils/api';

export const usePasswordResetRequest = () =>
  useMutation({
    mutationFn: (dto: PasswordResetRequest) =>
      api.post<void>('/auth/reset-password/request', dto, {failsInPlace: true}),
  });
