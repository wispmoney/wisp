import {Check} from 'lucide-react';
import {type ReactNode, useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import type {FormMessageContent} from '@/components/core/form-message';
import {StepLinks} from '@/components/core/step-form';
import {WidestLabel} from '@/components/core/widest-label';

const WAIT_MS = 60_000;
const SAYS_SENT_MS = 3000;
const RESEND = 'Resend email';
const SENT = 'Link sent';
const waitLabel = (seconds: number) => `Resend in ${seconds}s`;

type ResendLinksProps = {
  isPending: boolean;
  onResend: (answer: {onSuccess: () => void; onError: (error: unknown) => void}) => void;
  failureOf: (error: unknown) => FormMessageContent;
  children: ReactNode;
};

export function ResendLinks({isPending, onResend, failureOf, children}: ResendLinksProps) {
  const [sentAt, setSentAt] = useState<number | null>(null);
  const [now, setNow] = useState(0);
  const [failure, setFailure] = useState<FormMessageContent | null>(null);
  const past = now - (sentAt ?? 0);
  const waits = sentAt !== null && past < WAIT_MS;
  const saysSent = waits && past < SAYS_SENT_MS;

  useEffect(() => {
    if (!waits) return;
    const tick = setTimeout(() => setNow(Date.now()), 1000 - (past % 1000));
    return () => clearTimeout(tick);
  }, [past, waits]);

  const resend = () => {
    setFailure(null);
    onResend({
      onSuccess: () => {
        const answered = Date.now();
        setSentAt(answered);
        setNow(answered);
      },
      onError: (error) => setFailure(failureOf(error)),
    });
  };

  const action = waits ? waitLabel(Math.ceil((WAIT_MS - past) / 1000)) : RESEND;

  return (
    <StepLinks message={failure}>
      <Button
        variant='text'
        waitsAt='middle'
        busy={isPending}
        busyLabel='Sending…'
        locked={waits}
        onClick={resend}
      >
        <WidestLabel
          labels={[RESEND, SENT, waitLabel(WAIT_MS / 1000)]}
          className='justify-items-center tabular-nums'
        >
          {saysSent ? (
            <span className='flex items-center gap-link-gap'>
              <Check aria-hidden />
              {SENT}
            </span>
          ) : (
            action
          )}
        </WidestLabel>
      </Button>
      <span role='status' className='sr-only'>
        {saysSent && SENT}
      </span>
      {children}
    </StepLinks>
  );
}
