import {useMutation, useQueryClient} from '@tanstack/react-query';
import {useNavigate, useRouter} from '@tanstack/react-router';
import type {Account, EmailVerifyRequest} from '@wisp/contracts';
import {useCallback} from 'react';
import {toast} from 'sonner';

import {CURRENT_ACCOUNT_KEY} from '@/hooks/use-current-account';
import {signIn} from '@/query-client';
import {HttpError, api} from '@/utils/api';

import {forgetSignUpPassword} from '../utils/sign-up-password';

export const VERIFY_EMAIL_MUTATION_KEY = ['verify-email'];

/** Takes the signed-in browser whose email is now verified into the app. */
export const useContinueVerified = () => {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();

  return useCallback(
    async () => {
      router.update({context: {isAuthenticated: true, isEmailVerified: true}});
      await queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY});

      await navigate({to: '/', replace: true});
      toast.success('Welcome to Wisp!', {
        description: 'Your email has been verified.',
        id: 'welcome',
      });
    },
    [navigate, queryClient, router],
  );
};

export const useVerifyEmail = () => {
  const continueVerified = useContinueVerified();

  const {mutateAsync: verifyEmail, isPending} = useMutation<Account, HttpError, EmailVerifyRequest>(
    {
      mutationKey: VERIFY_EMAIL_MUTATION_KEY,
      mutationFn: async (dto: EmailVerifyRequest) => {
        return await api.post<Account>('/auth/signup/verify', dto);
      },
      onSuccess: async (account) => {
        forgetSignUpPassword();
        signIn(account);
        await continueVerified();
      },
    },
  );

  return {verifyEmail, isPending};
};
