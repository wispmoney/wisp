import {useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {FormMessage, type FormMessageContent} from '@/components/core/form-message';
import {WidestLabel} from '@/components/core/widest-label';

import {useResendVerificationEmail} from '../api/use-resend-verification-email';
import {accessFailureRoom, signUpFailure} from '../utils/access-failure';

const RESEND_FAILED = "Couldn't send a new verification email. Try again.";
const RESEND_ROOM = accessFailureRoom(RESEND_FAILED);
const WAIT_SECONDS = 60;
const SEND = 'Send new verification email';
const waitLabel = (seconds: number) => `Resend in ${seconds}s`;

export function ResendCodeButton({email}: {email: string}) {
  const {resendVerificationEmail, isPending} = useResendVerificationEmail();
  const [wait, setWait] = useState(0);
  const [failure, setFailure] = useState<FormMessageContent | null>(null);

  useEffect(() => {
    if (wait === 0) return;
    const second = setTimeout(() => setWait(wait - 1), 1000);
    return () => clearTimeout(second);
  }, [wait]);

  const resend = () => {
    if (wait > 0) return;
    setFailure(null);
    resendVerificationEmail(
      {email},
      {
        onSuccess: () => setWait(WAIT_SECONDS),
        onError: (error) => setFailure(signUpFailure(error, RESEND_FAILED)),
      },
    );
  };

  return (
    <div className='flex flex-col items-center'>
      <FormMessage message={failure} room={RESEND_ROOM} />
      <Button
        variant='text'
        busy={isPending}
        aria-disabled={isPending || wait > 0 || undefined}
        onClick={resend}
        data-testid='resend-code-button'
      >
        <WidestLabel labels={[SEND, waitLabel(WAIT_SECONDS)]} className='justify-items-center'>
          {wait > 0 ? waitLabel(wait) : SEND}
        </WidestLabel>
      </Button>
    </div>
  );
}
