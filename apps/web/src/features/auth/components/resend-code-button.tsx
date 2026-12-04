import {CircleAlert} from 'lucide-react';
import {useEffect, useState} from 'react';

import {PendingLabel} from '@/components/shared/pending-label';
import {Alert, AlertDescription} from '@/components/ui/alert';
import {Button} from '@/components/ui/button';
import {wasToasted} from '@/utils/api';

import {useResendVerificationEmail} from '../api/use-resend-verification-email';

export function ResendCodeButton({email}: {email: string}) {
  const {resendVerificationEmail, isPending} = useResendVerificationEmail();
  const [cooldown, setCooldown] = useState(0);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let interval: NodeJS.Timeout;

    if (cooldown > 0) {
      interval = setInterval(() => {
        setCooldown((prevCooldown) => prevCooldown - 1);
      }, 1000);
    }
    return () => clearInterval(interval);
  }, [cooldown]);

  const handleResendClick = async () => {
    setFailed(false);
    try {
      await resendVerificationEmail({email});
      setCooldown(60);
    } catch (error) {
      // The api wrapper has already reported a rate limit or an unreachable Wisp.
      if (!wasToasted(error)) setFailed(true);
    }
  };

  return (
    <>
      <Button
        className='w-full whitespace-normal'
        type='button'
        variant='outline'
        onClick={handleResendClick}
        disabled={isPending || cooldown > 0}
        data-testid='resend-code-button'
      >
        {isPending ? (
          <PendingLabel>Sending new verification email…</PendingLabel>
        ) : cooldown > 0 ? (
          <span>Resend in {cooldown}s</span>
        ) : (
          <span>Send new verification email</span>
        )}
      </Button>
      {failed && (
        <Alert variant='destructive' role='alert'>
          <CircleAlert aria-hidden='true' />
          <AlertDescription>
            Couldn&apos;t send a new verification email. Try again.
          </AlertDescription>
        </Alert>
      )}
    </>
  );
}
