import {type ReactNode, useState} from 'react';

import {Button} from '@/components/core/button';
import type {FormMessageContent} from '@/components/core/form-message';
import {StepLinks} from '@/components/core/step-form';
import {SendAgainLabel} from '@/components/shared/send-again';
import {LINK_SENT, useSendAgain} from '@/hooks/use-send-again';

type ResendLinksProps = {
  isPending: boolean;
  onResend: (answer: {onSuccess: () => void; onError: (error: unknown) => void}) => void;
  failureOf: (error: unknown) => FormMessageContent;
  children: ReactNode;
};

export function ResendLinks({isPending, onResend, failureOf, children}: ResendLinksProps) {
  const again = useSendAgain();
  const [failure, setFailure] = useState<FormMessageContent | null>(null);

  const resend = () => {
    setFailure(null);
    onResend({
      onSuccess: again.noteSent,
      onError: (error) => setFailure(failureOf(error)),
    });
  };

  return (
    <StepLinks message={failure}>
      <Button
        variant='text'
        waitsAt='middle'
        busy={isPending}
        busyLabel='Sending…'
        locked={again.waits}
        onClick={resend}
      >
        <SendAgainLabel again={again} className='justify-items-center' />
      </Button>
      <span role='status' className='sr-only'>
        {again.saysSent && LINK_SENT}
      </span>
      {children}
    </StepLinks>
  );
}
