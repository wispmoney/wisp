import {useQuery} from '@tanstack/react-query';
import {useNavigate} from '@tanstack/react-router';
import type {Account} from '@wisp/contracts';
import {useEffect, useRef} from 'react';

import {Button, ButtonLink, InlineLink} from '@/components/core/button';
import {StepLinks} from '@/components/core/step-form';
import {currentAccountQuery, useCurrentAccount} from '@/hooks/use-current-account';
import {useLogOut} from '@/hooks/use-logout';
import type {HttpError} from '@/utils/request-errors';

import {useResendVerificationEmail} from '../../api/use-resend-verification-email';
import {firstPageOf, useContinueVerified, useVerifyEmail} from '../../api/use-verify-email';
import type {EmailVerifySearchParams} from '../../types/email-verify.dto';
import {signUpFailure} from '../../utils/access-failure';
import {AccessPage, Address, Paragraphs} from '../access-page';
import {ResendLinks} from '../resend-links';
import {VerifyEmailForm} from './verify-email-form';

const RESEND_FAILED = "Couldn't send a new confirmation email. Try again.";
const VERIFIED_CHECK_INTERVAL_MS = 5000;

function useContinueWhenVerifiedElsewhere(enabled: boolean) {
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

type VerifyEmailPageProps = {search: EmailVerifySearchParams; asksOtherTab: boolean};

export function VerifyEmailPage({search, asksOtherTab}: VerifyEmailPageProps) {
  const {currentAccount, isAuthenticated} = useCurrentAccount({skipFetch: true});
  const {logOut, isPending: isLoggingOut} = useLogOut();
  const {mutate: resendVerificationEmail, isPending: isResending} = useResendVerificationEmail();
  const navigate = useNavigate();

  const email = search.email ?? currentAccount?.email ?? undefined;
  const linkCode = search.code ? String(search.code) : undefined;
  const confirmation = useVerifyEmail({email, linkCode, asksOtherTab});
  useContinueWhenVerifiedElsewhere(isAuthenticated && confirmation.canBeConfirmedElsewhere);

  if (confirmation.isLeftBehind)
    return (
      <AccessPage title='Your email is confirmed' intro='You can close this tab.'>
        <ButtonLink to={firstPageOf(currentAccount)} reloadDocument>
          Continue here
        </ButtonLink>
      </AccessPage>
    );

  if (confirmation.isAskingOtherTab)
    return <AccessPage title='Confirming your email' intro='This takes a moment.' />;

  const signUpAgain = (
    <p>
      Wrong address?{' '}
      {isAuthenticated ? (
        <Button
          variant='sentence'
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
  );

  return (
    <AccessPage
      title='Check your email'
      intro={
        <Paragraphs>
          {email && (
            <p>
              Enter the 6-digit code from the email to{' '}
              <Address end='.' data-testid='verify-email-address'>
                {email}
              </Address>
            </p>
          )}
          <p>You can also open the link in the email.</p>
        </Paragraphs>
      }
    >
      {email && (
        <VerifyEmailForm
          key={`${email}-${linkCode}`}
          email={email}
          linkCode={linkCode}
          confirmation={confirmation}
        />
      )}
      {email ? (
        <ResendLinks
          isPending={isResending}
          onResend={(answer) => resendVerificationEmail({email}, answer)}
          failureOf={(error) => signUpFailure(error, RESEND_FAILED)}
        >
          {signUpAgain}
        </ResendLinks>
      ) : (
        <StepLinks>{signUpAgain}</StepLinks>
      )}
    </AccessPage>
  );
}
