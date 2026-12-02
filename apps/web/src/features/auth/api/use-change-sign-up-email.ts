import {useMutation, useQueryClient} from '@tanstack/react-query';
import type {Account, SignUpEmailChangeRequest} from '@wisp/contracts';
import {toast} from 'sonner';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {HttpError, api} from '@/utils/api';

/** Moves an account not yet confirmed to a corrected address; the API sends the new code there. */
export const useChangeSignUpEmail = () => {
  const queryClient = useQueryClient();

  const {mutateAsync: changeSignUpEmail, isPending} = useMutation<
    Account,
    HttpError,
    SignUpEmailChangeRequest
  >({
    mutationFn: (body) => api.post<Account>('/auth/signup/change-email', body),
    onSuccess: (account) => {
      queryClient.setQueryData(CURRENT_ACCOUNT_KEY, account);
      toast.success('New code sent', {description: `Check your inbox at ${account.email}.`});
    },
  });

  return {changeSignUpEmail, isPending};
};
