import {BANK_SYNC_LIVE, SIGN_UP_OPEN} from 'astro:env/server';
import {ArrowUpRight, Clock3} from 'lucide-react';

import {Button, ButtonLink} from '@/components/core/button';
import {cn} from '@/utils/cn';

import {APP_URL} from '../addresses';

export const TO_APP = {rel: 'noreferrer', 'data-carries-source': true} as const;

function SignUpLink({className, children}: {className?: string; children: string}) {
  return (
    <ButtonLink
      width='content'
      href={`${APP_URL}/signup`}
      className={cn('filled-ink', className)}
      trailingIcon={<ArrowUpRight aria-hidden />}
      {...TO_APP}
    >
      {children}
    </ButtonLink>
  );
}

type ClosedProps = {className?: string; until: string; children: string};

const Closed = ({className, until, children}: ClosedProps) => (
  <Button
    width='content'
    whyOff={until}
    className={cn('px-4', className)}
    icon={<Clock3 aria-hidden />}
  >
    {children}
  </Button>
);

export const SignUpButton = ({className}: {className?: string}) =>
  SIGN_UP_OPEN ? (
    <SignUpLink className={className}>Sign up free</SignUpLink>
  ) : (
    <Closed className={className} until='Opening soon'>
      Sign up free
    </Closed>
  );

export const PlusButton = () =>
  BANK_SYNC_LIVE && SIGN_UP_OPEN ? (
    <SignUpLink>Get Plus</SignUpLink>
  ) : (
    <Closed until={BANK_SYNC_LIVE ? 'Opening soon' : 'Coming soon'}>Get Plus</Closed>
  );
