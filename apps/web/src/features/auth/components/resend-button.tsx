import {Check} from 'lucide-react';
import {useEffect, useState} from 'react';

import {Button} from '@/components/core/button';
import {FormMessage, type FormMessageContent} from '@/components/core/form-message';
import {WidestLabel} from '@/components/core/widest-label';

const WAIT_MS = 60_000;
const SAYS_SENT_MS = 3000;
const RESEND = 'Resend email';
const waitLabel = (seconds: number) => `Resend in ${seconds}s`;

type ResendButtonProps = {
  sent: string;
  isPending: boolean;
  onResend: (answer: {onSuccess: () => void; onError: (error: unknown) => void}) => void;
  failureOf: (error: unknown) => FormMessageContent;
};

export function ResendButton({sent, isPending, onResend, failureOf}: ResendButtonProps) {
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

  const label = () => {
    if (isPending) return 'Sending…';
    if (saysSent)
      return (
        <span className='flex items-center gap-link-gap'>
          <Check aria-hidden />
          {sent}
        </span>
      );
    return waits ? waitLabel(Math.ceil((WAIT_MS - past) / 1000)) : RESEND;
  };

  return (
    <div className='flex flex-col items-center'>
      <FormMessage message={failure} />
      <Button
        variant='text'
        locked={isPending || waits}
        aria-busy={isPending || undefined}
        onClick={resend}
      >
        <WidestLabel
          labels={[RESEND, sent, waitLabel(WAIT_MS / 1000)]}
          className='justify-items-center'
        >
          {label()}
        </WidestLabel>
      </Button>
      <span role='status' className='sr-only'>
        {saysSent && sent}
      </span>
    </div>
  );
}
