import {useMutation} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import type {Account, SignUpRequest} from '@wisp/contracts';

import {browserTimeZone} from '@/features/settings/utils/time-zones';
import {signIn} from '@/query-client';
import {HttpError, api} from '@/utils/api';

/**
 * Where the visitor came from: the `ref` of the address they arrived at and the host of the site that linked here.
 * The referring page itself stays in the browser.
 */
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

  const {mutateAsync: signUp, isPending} = useMutation<Account, HttpError, SignUpRequest>({
    mutationFn: async (signUpDto: SignUpRequest) => {
      // The account starts in this browser's time zone; the API stores its default when there is none.
      const body = {
        ...signUpDto,
        timeZone: browserTimeZone(),
        ...sourceTag(),
      } satisfies SignUpRequest;
      return await api.post<Account>('/auth/signup', body);
    },
    onSuccess: (account) => {
      signIn(account);
      return navigate({to: '/verify-email', replace: true});
    },
  });
  return {signUp, isPending};
};
