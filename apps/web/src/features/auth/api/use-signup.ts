import {useMutation} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import type {SignUpRequest} from '@wisp/contracts';

import {useIsDemo} from '@/hooks/use-current-account';
import {endDemoForSignUp} from '@/query-client';
import {api} from '@/utils/api';
import {arrivedFrom} from '@/utils/arrived-from';
import {forgetDemo} from '@/utils/demo-source';
import {normalizeEmail} from '@/utils/normalize-email';
import {HttpError} from '@/utils/request-errors';
import {browserTimeZone} from '@/utils/time-zones';

import {rememberSignUpPassword} from './open-sign-up';

export const useSignUp = () => {
  const navigate = useNavigate();
  const isDemo = useIsDemo();

  const {mutate: signUp, isPending} = useMutation<void, HttpError, SignUpRequest>({
    mutationFn: async (signUpDto: SignUpRequest) => {
      const body = {
        ...signUpDto,
        timeZone: browserTimeZone(),
        ...arrivedFrom(),
      } satisfies SignUpRequest;
      await api.post('/auth/signup', body, {failsInPlace: true});
    },
    onSuccess: (_data, {email, password}) => {
      if (isDemo) endDemoForSignUp();
      forgetDemo();
      rememberSignUpPassword(email, password);
      return navigate({to: '/verify-email', search: {email: normalizeEmail(email)}, replace: true});
    },
  });
  return {signUp, isPending};
};
