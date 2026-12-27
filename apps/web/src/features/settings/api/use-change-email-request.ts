import {useMutation} from '@tanstack/react-query';
import {type EmailChangeRequest, INVALID_PASSWORD_CODE} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';

export const EMAIL_CHANGE_FAILED = "Couldn't send a verification link. Try again.";

export const useChangeEmailRequest = () => {
  const {mutateAsync: changeEmailRequest, isPending} = useMutation<
    void,
    HttpError,
    EmailChangeRequest
  >({
    mutationFn: async (dto) => {
      await api.post('/auth/change-email/request', dto, {
        expectUnauthorized: INVALID_PASSWORD_CODE,
        failsInPlace: true,
      });
    },
  });

  return {changeEmailRequest, isPending};
};
