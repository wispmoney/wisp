import {useIsMutating, useQuery} from '@tanstack/react-query';
import {Link, useNavigate} from '@tanstack/react-router';
import type {Account} from '@wisp/contracts';
import {useEffect, useRef} from 'react';

import {Button} from '@/components/ui/button';
import {currentAccountQuery, useCurrentAccount} from '@/hooks/use-current-account';
import {useLogOut} from '@/hooks/use-logout';
import {signIn} from '@/query-client';
import {type HttpError, api} from '@/utils/api';

import {VERIFY_EMAIL_MUTATION_KEY, useContinueVerified} from '../../api/use-verify-email';
import type {EmailVerifySearchParams} from '../../types/email-verify.dto';
import {signUpPasswordFor} from '../../utils/sign-up-password';
import {AuthLayout} from '../auth-layout';
import {FadeSwitch} from '../fade-switch';
import {ResendCodeButton} from '../resend-code-button';
import {VerifyEmailForm} from './verify-email-form';

const VERIFIED_CHECK_INTERVAL_MS = 5000;

function useContinueWhenVerifiedElsewhere(isWaiting: boolean) {
  const isVerifyingHere = useIsMutating({mutationKey: VERIFY_EMAIL_MUTATION_KEY}) > 0;
  const enabled = isWaiting && !isVerifyingHere;
  const continueVerified = useContinueVerified();
  const hasContinued = useRef(false);
  const {data} = useQuery<Account, HttpError>({
    ...currentAccountQuery,
    enabled,
    refetchOnWindowFocus: 'always',
    refetchInterval: (query) =>
      query.state.data?.isEmailVerified ? false : VERIFIED_CHECK_INTERVAL_MS,
  });
  const isVerified = enabled && !!data?.isEmailVerified;

  useEffect(() => {
    if (!isVerified || hasContinued.current) return;
    hasContinued.current = true;
    void continueVerified();
  }, [isVerified, continueVerified]);
}

function useContinueWhenConfirmedInAnotherTab(isSignedOut: boolean) {
  const isVerifyingHere = useIsMutating({mutationKey: VERIFY_EMAIL_MUTATION_KEY}) > 0;
  const continueVerified = useContinueVerified();

  useEffect(() => {
    if (!isSignedOut || isVerifyingHere) return;
    let cancelled = false;
    const check = async () => {
      if (document.visibilityState !== 'visible') return;
      const account = await api
        .get<Account>('/accounts/me', {expectUnauthorized: true, quiet: true})
        .catch(() => null);
      if (cancelled || !account?.isEmailVerified) return;
      cancelled = true;
      signIn(account);
      await continueVerified();
    };
    const onVisibilityChange = () => void check();
    document.addEventListener('visibilitychange', onVisibilityChange);
    return () => {
      cancelled = true;
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [isSignedOut, isVerifyingHere, continueVerified]);
}

export function VerifyEmailPage({search}: {search: EmailVerifySearchParams}) {
  const {currentAccount, isAuthenticated} = useCurrentAccount({skipFetch: true});
  const {logOut, isPending: isLoggingOut} = useLogOut();
  const navigate = useNavigate();

  const email = search.email ?? currentAccount?.email;
  const linkCode = search.code ? String(search.code) : undefined;
  useContinueWhenVerifiedElsewhere(isAuthenticated);
  useContinueWhenConfirmedInAnotherTab(!isAuthenticated);

  return (
    <AuthLayout title='Check your email'>
      <FadeSwitch
        viewKey='verify-content'
        layout
        className='flex w-full flex-col items-center gap-4'
      >
        <div className='w-full text-center text-body-small text-muted-foreground'>
          <p>We sent a 6-digit code to</p>
          <p
            className='mt-1 font-medium wrap-break-word text-foreground'
            data-testid='verify-email-address'
          >
            {email ?? 'your email address'}
          </p>
          <p className='mt-3 text-body-small leading-5'>
            You can also open the link in the email, in any browser.
          </p>
        </div>
        {email && (
          <div className='flex w-full flex-col gap-2'>
            <VerifyEmailForm
              key={`${email}-${linkCode}`}
              email={email}
              linkCode={linkCode}
              rememberedPassword={signUpPasswordFor(email)}
            />
            <ResendCodeButton email={email} />
          </div>
        )}
        <p className='pt-0 text-center text-body-small text-muted-foreground'>
          Wrong address?{' '}
          {isAuthenticated ? (
            <Button
              variant='link'
              className='h-fit px-1 py-0 text-foreground'
              onClick={() => void logOut().then(() => navigate({to: '/signup'}))}
              disabled={isLoggingOut}
              data-testid='sign-up-again-button'
            >
              {isLoggingOut ? 'Logging out…' : 'Sign up again'}
            </Button>
          ) : (
            <Button variant='link' asChild className='h-fit px-1 py-0'>
              <Link to='/signup' className='text-foreground' data-testid='sign-up-again-link'>
                Sign up again
              </Link>
            </Button>
          )}
        </p>
      </FadeSwitch>
    </AuthLayout>
  );
}
