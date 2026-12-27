import {useMutation} from '@tanstack/react-query';
import {type EmailChangeRequest, INVALID_PASSWORD_CODE} from '@wisp/contracts';

import {api} from '@/utils/api';
import {useWritesTo} from '@/utils/unconfirmed-write';

import {PENDING_EMAIL_QUERY_KEY} from './query-keys';

export const EMAIL_CHANGE_FAILED = "Couldn't send a verification link. Try again.";

export const useChangeEmailRequest = () => {
  const writes = useWritesTo([{queryKey: PENDING_EMAIL_QUERY_KEY}]);
  const {mutateAsync: changeEmailRequest, isPending} = useMutation({
    ...writes,
    mutationFn: async (dto: EmailChangeRequest) => {
      await api.post('/auth/change-email/request', dto, {
        expectUnauthorized: INVALID_PASSWORD_CODE,
        failsInPlace: true,
      });
    },
  });

  return {changeEmailRequest, isPending};
};
