import {Check, Mail} from 'lucide-react';
import type {ComponentProps, ReactNode} from 'react';

import {Button} from '@/components/core/button';
import {FailingLine} from '@/components/core/gives-way';
import {HoldRoom} from '@/components/core/hold-room';
import {EmailAddress} from '@/components/shared/email-address';
import {SendAgainLabel} from '@/components/shared/send-again';
import {addressParts} from '@/utils/address-parts';

import type {ComputerLink} from '../api/use-computer-link';
import {COMPUTER_LINK} from '../utils/computer-link-copy';

function SentLine({
  email,
  isSent,
  children,
}: {
  email: string;
  isSent: boolean;
  children: ReactNode;
}) {
  const [name, domain] = addressParts(email);
  return (
    <HoldRoom as='text' room={[[COMPUTER_LINK.sentTo, `${name}\u200b${domain}`]]}>
      {isSent ? (
        <>
          {COMPUTER_LINK.sentTo}
          <EmailAddress>{email}</EmailAddress>
        </>
      ) : (
        children
      )}
    </HoldRoom>
  );
}

export function QuietComputerLink({link}: {link: ComputerLink}) {
  const {send, isPending, failed, failure, email, again} = link;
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
      <div role='status' className='pb-2 text-detail text-pretty wrap-anywhere text-ink-quiet'>
        <FailingLine failure={failure}>
          <SentLine email={email} isSent={again.isSent}>
            {COMPUTER_LINK.opens}
          </SentLine>
        </FailingLine>
      </div>
    </div>
  );
}

const LEADING = {variant: 'primary'} as const;
const SECOND = {variant: 'text', height: 'filled'} as const;

export function ComputerLinkFirst({
  link,
  locked,
  line,
  chooseFile,
}: {
  link: ComputerLink;
  locked: boolean;
  line: ReactNode;
  chooseFile: Pick<ComponentProps<typeof Button>, 'busy' | 'busyLabel' | 'onClick'>;
}) {
  const {send, isPending, failed, failure, email, again} = link;
  const [forLink, forFile] = again.isSent ? [SECOND, LEADING] : [LEADING, SECOND];
  return (
    <>
      <div
        role='status'
        className='w-full text-center font-text text-detail text-balance wrap-anywhere text-ink-quiet'
      >
        <FailingLine failure={failure}>
          <SentLine email={email} isSent={again.isSent}>
            {line}
          </SentLine>
        </FailingLine>
      </div>
      <Button
        {...forLink}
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
      <Button {...forFile} {...chooseFile}>
        Choose file
      </Button>
    </>
  );
}
