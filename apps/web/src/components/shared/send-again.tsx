import {Check} from 'lucide-react';
import type {ReactNode} from 'react';

import {WidestLabel} from '@/components/core/widest-label';
import {LINK_SENT, RESEND_WAIT_SECONDS, type useSendAgain} from '@/hooks/use-send-again';
import {cn} from '@/utils/cn';

const RESEND = 'Resend email';
const waitLabel = (seconds: number) => `Resend in ${seconds}s`;

export function SendAgainLabel({
  again: {waits, isSent, saysSent, secondsLeft},
  first,
  icon,
  className,
}: {
  again: ReturnType<typeof useSendAgain>;
  first?: string;
  icon?: ReactNode;
  className?: string;
}) {
  const ready = isSent || first === undefined ? RESEND : first;
  const words = waits ? waitLabel(secondsLeft) : ready;
  return (
    <WidestLabel
      holdsHeight
      icon={icon}
      labels={[RESEND, LINK_SENT, waitLabel(RESEND_WAIT_SECONDS), ...(first ? [first] : [])]}
      className={cn('tabular-nums', className)}
    >
      {saysSent ? (
        <span className='flex items-center gap-link-gap'>
          {first === undefined && <Check aria-hidden />}
          {LINK_SENT}
        </span>
      ) : (
        words
      )}
    </WidestLabel>
  );
}
