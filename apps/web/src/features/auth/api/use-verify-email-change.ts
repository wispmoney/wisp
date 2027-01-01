import {useMutation, useQueryClient} from '@tanstack/react-query';
import {AUTH_ERROR_COPY, type Account, type EmailChangeVerifyRequest} from '@wisp/contracts';

import {notice} from '@/components/core/notice';
import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {api, errorCode, wasToasted} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';

const TOAST_ID = 'verify-email-change';

export const useVerifyEmailChange = () => {
  const queryClient = useQueryClient();

  const {mutate: verifyEmailChange, isPending} = useMutation<
    void,
    HttpError,
    EmailChangeVerifyRequest
  >({
    mutationFn: async (dto: EmailChangeVerifyRequest) => {
      await api.post('/auth/change-email/verify', dto);
    },
    onMutate: () => {
      notice.waiting('Confirming your new email…', {id: TOAST_ID});
    },
    onSuccess: async (_data, {email}) => {
      queryClient.setQueryData(CURRENT_ACCOUNT_KEY, (account?: Account) =>
        account ? {...account, email} : account,
      );
      await queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY});
      notice('Email changed', {
        id: TOAST_ID,
        description: `You'll now log in with ${email}.`,
      });
    },
    onError: (error) => {
      if (wasToasted(error)) {
        notice.close(TOAST_ID);
        return;
      }
      const refusal = errorCode(error, ['email_change_link_invalid']);
      const {title, description} = refusal
        ? AUTH_ERROR_COPY[refusal]
        : {title: "Couldn't confirm your new email", description: 'Open the link again.'};
      notice.failure(title, {id: TOAST_ID, description});
    },
  });

  return {verifyEmailChange, isPending};
};
