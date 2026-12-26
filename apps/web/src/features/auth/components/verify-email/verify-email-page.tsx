import {useIsMutating, useQuery} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import type {Account} from '@wisp/contracts';
import {useEffect, useRef} from 'react';

import {Button, InlineLink} from '@/components/core/button';
import {StepLinks} from '@/components/core/step-form';
import {currentAccountQuery, useCurrentAccount} from '@/hooks/use-current-account';
import {useLogOut} from '@/hooks/use-logout';
import {signIn} from '@/query-client';
import {type HttpError, api} from '@/utils/api';

import {useResendVerificationEmail} from '../../api/use-resend-verification-email';
import {VERIFY_EMAIL_MUTATION_KEY, useContinueVerified} from '../../api/use-verify-email';
import type {EmailVerifySearchParams} from '../../types/email-verify.dto';
import {signUpFailure} from '../../utils/access-failure';
import {signUpPasswordFor} from '../../utils/sign-up-password';
import {AccessPage, Address, Paragraphs} from '../access-page';
import {ResendButton} from '../resend-button';
import {VerifyEmailForm} from './verify-email-form';

const RESEND_FAILED = "Couldn't send a new verification email. Try again.";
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
  const {resendVerificationEmail, isPending: isResending} = useResendVerificationEmail();
  const navigate = useNavigate();

  const email = search.email ?? currentAccount?.email;
  const linkCode = search.code ? String(search.code) : undefined;
  useContinueWhenVerifiedElsewhere(isAuthenticated);
  useContinueWhenConfirmedInAnotherTab(!isAuthenticated);

  return (
    <AccessPage
      title='Check your email'
      intro={
        <Paragraphs>
          {email && (
            <p>
              Enter the 6-digit code from the email to{' '}
              <Address data-testid='verify-email-address'>{email}</Address>.
            </p>
          )}
          <p>You can also open the link in the email, in any browser.</p>
        </Paragraphs>
      }
    >
      {email && (
        <VerifyEmailForm
          key={`${email}-${linkCode}`}
          email={email}
          linkCode={linkCode}
          rememberedPassword={signUpPasswordFor(email)}
        />
      )}
      <StepLinks
        above={
          email && (
            <ResendButton
              sent='Email sent'
              isPending={isResending}
              onResend={(answer) => resendVerificationEmail({email}, answer)}
              failureOf={(error) => signUpFailure(error, RESEND_FAILED)}
            />
          )
        }
      >
        <p>
          Wrong address?{' '}
          {isAuthenticated ? (
            <Button
              variant='inline'
              onClick={() => void logOut().then(() => navigate({to: '/signup'}))}
              busy={isLoggingOut}
              busyLabel='Logging out…'
              data-testid='sign-up-again-button'
            >
              Sign up again
            </Button>
          ) : (
            <InlineLink to='/signup' data-testid='sign-up-again-link'>
              Sign up again
            </InlineLink>
          )}
        </p>
      </StepLinks>
    </AccessPage>
  );
}
