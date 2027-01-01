import {useMutation} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import type {Account, LogInRequest} from '@wisp/contracts';

import {signIn} from '@/query-client';
import {api} from '@/utils/api';
import {HttpError} from '@/utils/request-errors';
import {returnAddressOf} from '@/utils/return-page';

import {rememberSignUpPassword} from './open-sign-up';

type LogInOptions = {redirectTo?: string; onAccepted: () => Promise<void>};

export const useLogIn = ({redirectTo, onAccepted}: LogInOptions) => {
  const navigate = useNavigate();

  const {mutate: logIn, isPending} = useMutation<Account, HttpError, LogInRequest>({
    mutationFn: async (logInDto: LogInRequest) => {
      return await api.post<Account>('/auth/login', logInDto, {
        expectUnauthorized: true,
        failsInPlace: true,
      });
    },
    onSuccess: async (account, {password}) => {
      await onAccepted();
      const returnAddress = returnAddressOf(account.id);
      signIn(account);

      if (!account.isEmailVerified && account.email) {
        rememberSignUpPassword(account.email, password);
        return navigate({to: '/verify-email', search: {email: account.email}, replace: true});
      }
      if (redirectTo) return navigate({href: redirectTo, replace: true});
      if (!returnAddress) return navigate({to: '/', replace: true});
      return navigate({
        href: returnAddress,
        replace: true,
      });
    },
  });
  return {logIn, isPending};
};
