import {useIsMutating, useQuery} from '@tanstack/react-query';
import {Link, createFileRoute, redirect, useNavigate} from '@tanstack/react-router';
import {zodValidator} from '@tanstack/zod-adapter';
import type {Account} from '@wisp/contracts';
import {useEffect, useRef} from 'react';
import {toast} from 'sonner';

import {Button} from '@/components/ui/button';
import {VERIFY_EMAIL_MUTATION_KEY, useContinueVerified} from '@/features/auth/api/use-verify-email';
import {AuthLayout} from '@/features/auth/components/auth-layout';
import {FadeSwitch} from '@/features/auth/components/fade-switch';
import {ResendCodeButton} from '@/features/auth/components/resend-code-button';
import {VerifyEmailForm} from '@/features/auth/components/verify-email/verify-email-form';
import {searchParamsSchema} from '@/features/auth/types/email-verify.dto';
import {signUpPasswordFor} from '@/features/auth/utils/sign-up-password';
import {currentAccountQuery, useCurrentAccount} from '@/hooks/use-current-account';
import {useLogOut} from '@/hooks/use-logout';
import {signIn} from '@/query-client';
import {type HttpError, api} from '@/utils/api';

const VERIFIED_CHECK_INTERVAL_MS = 5000;

export const Route = createFileRoute('/verify-email')({
  component: VerifyEmailIndex,
  validateSearch: zodValidator(searchParamsSchema),
  beforeLoad: ({context, search}) => {
    if (context.isAuthenticated && context.isEmailVerified) {
      toast.info('Your email has already been verified.', {id: 'email-already-verified'});
      throw redirect({to: '/'});
    }

    // A signed-out tab knows the address only from the link or the sign-up it came from.
    if (!context.isAuthenticated && !search.email) {
      toast.error('Invalid verification link', {
        description: 'Log in to request a new link.',
        id: 'invalid-verification-link',
      });
      throw redirect({to: '/login'});
    }
  },
});

/**
 * While a signed-in tab waits for its email to be verified, it re-checks the account when it
 * becomes visible and every few seconds while visible, so a link opened in another browser moves
 * it on as if the code had been entered here. A code being verified in this tab continues by itself.
 */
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

/**
 * A signed-out tab gets a session only from a confirmation in another tab of this browser, which
 * shares its cookie, so it checks when it becomes visible again. The check stays out of the
 * account query: a failed check there signs the tab out.
 */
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

function VerifyEmailIndex() {
  const searchParams = Route.useSearch();
  const {currentAccount, isAuthenticated} = useCurrentAccount({skipFetch: true});
  const {logOut, isPending: isLoggingOut} = useLogOut();
  const navigate = useNavigate();

  const email = searchParams.email ?? currentAccount?.email;
  const linkCode = searchParams.code ? String(searchParams.code) : undefined;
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
