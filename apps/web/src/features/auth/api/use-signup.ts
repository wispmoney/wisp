import {useMutation} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import type {MessageResponse, SignUpRequest} from '@wisp/contracts';

import {browserTimeZone} from '@/features/settings/utils/time-zones';
import {HttpError, api} from '@/utils/api';

import {normalizeEmail, rememberSignUpPassword} from '../utils/sign-up-password';

function sourceTag(): Pick<SignUpRequest, 'ref' | 'referrer'> {
  const ref = new URLSearchParams(window.location.search).get('ref') ?? undefined;
  let referrer: string | undefined;
  try {
    const from = new URL(document.referrer);
    if (from.origin !== window.location.origin) referrer = from.hostname;
  } catch {
    // No referrer, or one the browser trimmed to nothing.
  }
  return {ref, referrer};
}

export const useSignUp = () => {
  const navigate = useNavigate();

  const {mutateAsync: signUp, isPending} = useMutation<MessageResponse, HttpError, SignUpRequest>({
    mutationFn: async (signUpDto: SignUpRequest) => {
      const body = {
        ...signUpDto,
        timeZone: browserTimeZone(),
        ...sourceTag(),
      } satisfies SignUpRequest;
      return await api.post<MessageResponse>('/auth/signup', body);
    },
    onSuccess: (_reply, {email, password}) => {
      rememberSignUpPassword(email, password);
      return navigate({to: '/verify-email', search: {email: normalizeEmail(email)}, replace: true});
    },
  });
  return {signUp, isPending};
};
