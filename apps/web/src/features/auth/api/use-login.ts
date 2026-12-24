import {useMutation} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import type {Account, LogInRequest} from '@wisp/contracts';

import {OPENED_BY_ADDRESS} from '@/hooks/use-bank-transaction-inspector';
import {signIn} from '@/query-client';
import {HttpError, api} from '@/utils/api';
import {returnPageOf} from '@/utils/return-page';

import {rememberSignUpPassword} from '../utils/sign-up-password';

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
      const returnPage = returnPageOf(account.id);
      signIn(account);

      if (!account.isEmailVerified) {
        rememberSignUpPassword(account.email, password);
        return navigate({to: '/verify-email', search: {email: account.email}, replace: true});
      }
      if (redirectTo) return navigate({href: redirectTo, replace: true});
      if (!returnPage) return navigate({to: '/', replace: true});
      const {href, shownAs} = returnPage;
      return navigate({
        href,
        mask: shownAs ? {to: shownAs} : undefined,
        state: {transactionOpenedAt: OPENED_BY_ADDRESS},
        replace: true,
      });
    },
  });
  return {logIn, isPending};
};
