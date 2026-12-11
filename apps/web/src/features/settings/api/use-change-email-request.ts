import {useMutation} from '@tanstack/react-query';
import type {EmailChangeRequest} from '@wisp/contracts';

import {HttpError, INVALID_PASSWORD_MESSAGE, api} from '@/utils/api';

export const EMAIL_CHANGE_FAILED = "Couldn't send a verification link. Try again.";

export const useChangeEmailRequest = () => {
  const {mutateAsync: changeEmailRequest, isPending} = useMutation<
    void,
    HttpError,
    EmailChangeRequest
  >({
    mutationFn: async (dto) => {
      await api.post('/auth/change-email/request', dto, {
        expectUnauthorized: INVALID_PASSWORD_MESSAGE,
      });
    },
  });

  return {changeEmailRequest, isPending};
};
