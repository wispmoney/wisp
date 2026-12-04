import {useMutation} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import type {Account, LogInRequest} from '@wisp/contracts';

import {signIn} from '@/query-client';
import {HttpError, api} from '@/utils/api';

import {rememberSignUpPassword} from '../utils/sign-up-password';

export const useLogIn = (redirectTo?: string) => {
  const navigate = useNavigate();

  const {mutate: logIn, isPending} = useMutation<Account, HttpError, LogInRequest>({
    mutationFn: async (logInDto: LogInRequest) => {
      return await api.post<Account>('/auth/login', logInDto, {expectUnauthorized: true});
    },
    onSuccess: (account, {password}) => {
      signIn(account);

      if (!account.isEmailVerified) {
        rememberSignUpPassword(account.email, password);
        return navigate({to: '/verify-email', search: {email: account.email}, replace: true});
      }
      return redirectTo
        ? navigate({href: redirectTo, replace: true})
        : navigate({to: '/', replace: true});
    },
  });
  return {logIn, isPending};
};
