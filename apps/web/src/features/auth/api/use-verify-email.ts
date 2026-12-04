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

export const useContinueVerified = () => {
  const queryClient = useQueryClient();
  const router = useRouter();
  const navigate = useNavigate();

  return useCallback(async () => {
    router.update({context: {isAuthenticated: true, isEmailVerified: true}});
    await queryClient.invalidateQueries({queryKey: CURRENT_ACCOUNT_KEY});

    await navigate({to: '/', replace: true});
    toast.success('Welcome to Wisp!', {
      description: 'Your email has been verified.',
      id: 'welcome',
    });
  }, [navigate, queryClient, router]);
};

/** `quiet` is for a confirmation the user didn't click for: the form reports its failure instead of a toast. */
type VerifyEmailVariables = EmailVerifyRequest & {quiet?: boolean};

export const useVerifyEmail = () => {
  const continueVerified = useContinueVerified();

  const {mutateAsync: verifyEmail, isPending} = useMutation<
    Account,
    HttpError,
    VerifyEmailVariables
  >({
    mutationKey: VERIFY_EMAIL_MUTATION_KEY,
    mutationFn: async ({quiet, ...dto}) => {
      return await api.post<Account>('/auth/signup/verify', dto satisfies EmailVerifyRequest, {
        quiet,
      });
    },
    onSuccess: async (account) => {
      forgetSignUpPassword();
      signIn(account);
      await continueVerified();
    },
  });

  return {verifyEmail, isPending};
};
