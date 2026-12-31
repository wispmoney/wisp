import {useMutation} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import type {SignUpRequest} from '@wisp/contracts';

import {HttpError, api} from '@/utils/api';
import {normalizeEmail} from '@/utils/normalize-email';
import {browserTimeZone} from '@/utils/time-zones';

import {rememberSignUpPassword} from './open-sign-up';

function sourceTag(): Pick<SignUpRequest, 'ref' | 'referrer'> {
  const search = new URLSearchParams(window.location.search);
  const ref = search.get('ref') ?? undefined;
  let referrer = search.get('referrer') ?? undefined;
  if (!referrer && document.referrer) {
    const from = new URL(document.referrer);
    if (from.origin !== window.location.origin) referrer = from.hostname;
  }
  return {ref, referrer};
}

export const useSignUp = () => {
  const navigate = useNavigate();

  const {mutate: signUp, isPending} = useMutation<void, HttpError, SignUpRequest>({
    mutationFn: async (signUpDto: SignUpRequest) => {
      const body = {
        ...signUpDto,
        timeZone: browserTimeZone(),
        ...sourceTag(),
      } satisfies SignUpRequest;
      await api.post('/auth/signup', body, {failsInPlace: true});
    },
    onSuccess: (_data, {email, password}) => {
      rememberSignUpPassword(email, password);
      return navigate({to: '/verify-email', search: {email: normalizeEmail(email)}, replace: true});
    },
  });
  return {signUp, isPending};
};
