import {useIsMutating, useMutation} from '@tanstack/react-query';
import {type AccountDeleteRequest, INVALID_PASSWORD_CODE} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {signOut} from '@/query-client';
import {api} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';
import {useWritesTo} from '@/utils/unconfirmed-write';

const DELETE_ACCOUNT_KEY = ['account', 'delete'];

export const useDeleteAccount = () => {
  const {onError} = useWritesTo([{queryKey: CURRENT_ACCOUNT_KEY}]);
  const isPending = useIsMutating({mutationKey: DELETE_ACCOUNT_KEY}) > 0;
  const {mutateAsync: deleteAccount} = useMutation<
    void,
    HttpError,
    AccountDeleteRequest | undefined
  >({
    mutationKey: DELETE_ACCOUNT_KEY,
    mutationFn: async (dto) => {
      await api.delete('/accounts/me', dto, {
        expectUnauthorized: INVALID_PASSWORD_CODE,
        failsInPlace: true,
      });
    },
    onSuccess: () => {
      signOut();
      notice('Account deleted');
    },
    onError: (error) => onError(error),
  });

  return {deleteAccount, isPending};
};
