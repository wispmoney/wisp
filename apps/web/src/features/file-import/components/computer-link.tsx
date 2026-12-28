import {CircleCheck, Mail} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {FailingLine} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';

import {useComputerLink} from '../api/use-computer-link';
import {COMPUTER_LINK} from '../utils/computer-link-copy';

export function QuietComputerLink({bankId}: {bankId: string}) {
  const {send, isPending, failed, failure, sentTo, sentLine} = useComputerLink(bankId);
  return (
    <div className='border-t border-rule py-1 font-text'>
      <HoldRoom
        room={[
          <span
            key='sent'
            data-words={sentLine}
            className='block pl-6.5 text-copy wrap-anywhere after:content-[attr(data-words)]'
          />,
        ]}
      >
        <div role='status' className='flex min-h-link items-center'>
          {sentTo ? (
            <span className='flex gap-2 text-copy text-ink-soft'>
              <CircleCheck
                aria-hidden
                className='mt-0.5 size-4.5 shrink-0 icon-stroke text-positive'
              />
              <span className='min-w-0 wrap-anywhere'>{sentTo}</span>
            </span>
          ) : (
            <Button
              variant='text'
              icon={<Mail aria-hidden />}
              busy={isPending}
              busyLabel={COMPUTER_LINK.sending}
              failed={failed}
              onClick={() => void send()}
            >
              {COMPUTER_LINK.ask}
            </Button>
          )}
        </div>
      </HoldRoom>
      <div className='pb-2 text-detail text-pretty text-ink-quiet'>
        <FailingLine failure={failure}>{COMPUTER_LINK.opens}</FailingLine>
      </div>
    </div>
  );
}

export function LeadingComputerLink({
  bankId,
  locked,
  line,
  children,
}: {
  bankId: string;
  locked: boolean;
  line: ReactNode;
  children: ReactNode;
}) {
  const {send, isPending, failed, failure, sentTo} = useComputerLink(bankId);
  return (
    <>
      <div
        role='status'
        className='w-full text-center font-text text-detail text-balance wrap-anywhere text-ink-quiet'
      >
        <FailingLine failure={failure}>{sentTo ?? line}</FailingLine>
      </div>
      <Button
        icon={<Mail aria-hidden />}
        busy={isPending}
        busyLabel={COMPUTER_LINK.sending}
        failed={failed}
        locked={locked}
        disabled={sentTo !== undefined}
        onClick={() => void send()}
      >
        {sentTo ? COMPUTER_LINK.sent : COMPUTER_LINK.ask}
      </Button>
      {children}
    </>
  );
}
