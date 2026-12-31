import {BANK_SYNC_LIVE, SIGN_UP_OPEN} from 'astro:env/server';
import {ArrowUpRight, Clock3} from 'lucide-react';
import type {ComponentProps} from 'react';

import {Button, ButtonLink} from '@/components/core/button';

import {APP_URL, TO_APP} from '../addresses';

type Size = {size?: ComponentProps<typeof ButtonLink>['size']};

function SignUpLink({size, children}: Size & {children: string}) {
  return (
    <ButtonLink
      tone='ink'
      width='content'
      size={size}
      href={`${APP_URL}/signup`}
      trailingIcon={<ArrowUpRight aria-hidden />}
      {...TO_APP}
    >
      {children}
    </ButtonLink>
  );
}

type ClosedProps = Size & {until: string; children: string};

const Closed = ({size, until, children}: ClosedProps) => (
  <Button width='content' size={size} whyOff={until} icon={<Clock3 aria-hidden />}>
    {children}
  </Button>
);

export const SignUpButton = ({size}: Size) =>
  SIGN_UP_OPEN ? (
    <SignUpLink size={size}>Sign up free</SignUpLink>
  ) : (
    <Closed size={size} until='Opening soon'>
      Sign up free
    </Closed>
  );

export const PlusButton = () =>
  BANK_SYNC_LIVE && SIGN_UP_OPEN ? (
    <SignUpLink>Get Plus</SignUpLink>
  ) : (
    <Closed until={BANK_SYNC_LIVE ? 'Opening soon' : 'Coming soon'}>Get Plus</Closed>
  );
