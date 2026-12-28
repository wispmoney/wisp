import {Check, Mail} from 'lucide-react';
import type {ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {FailingLine} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';
import {SendAgainLabel} from '@/components/shared/send-again';

import type {ComputerLink} from '../api/use-computer-link';
import {COMPUTER_LINK} from '../utils/computer-link-copy';

export function QuietComputerLink({link}: {link: ComputerLink}) {
  const {send, isPending, failed, failure, sentTo, sentLine, again} = link;
  return (
    <div className='border-t border-rule py-1 font-text'>
      <Button
        variant='text'
        icon={again.saysSent ? <Check aria-hidden /> : <Mail aria-hidden />}
        busy={isPending}
        busyLabel={COMPUTER_LINK.sending}
        failed={failed}
        locked={again.waits}
        onClick={() => void send()}
      >
        <SendAgainLabel again={again} first={COMPUTER_LINK.ask} />
      </Button>
      <div role='status' className='pb-2 text-detail text-balance wrap-anywhere text-ink-quiet'>
        <FailingLine failure={failure}>
          <HoldRoom as='text' room={[sentLine]}>
            {sentTo ?? COMPUTER_LINK.opens}
          </HoldRoom>
        </FailingLine>
      </div>
    </div>
  );
}

export function LeadingComputerLink({
  link,
  locked,
  line,
  children,
}: {
  link: ComputerLink;
  locked: boolean;
  line: ReactNode;
  children: ReactNode;
}) {
  const {send, isPending, failed, failure, sentTo, sentLine, again} = link;
  return (
    <>
      <div
        role='status'
        className='w-full text-center font-text text-detail text-balance wrap-anywhere text-ink-quiet'
      >
        <FailingLine failure={failure}>
          <HoldRoom as='text' room={[sentLine]}>
            {sentTo ?? line}
          </HoldRoom>
        </FailingLine>
      </div>
      <Button
        busy={isPending}
        busyLabel={COMPUTER_LINK.sending}
        failed={failed}
        locked={locked || again.waits}
        onClick={() => void send()}
      >
        <SendAgainLabel
          again={again}
          first={COMPUTER_LINK.ask}
          icon={again.saysSent ? <Check aria-hidden /> : <Mail aria-hidden />}
          className='justify-items-center'
        />
      </Button>
      {children}
    </>
  );
}
