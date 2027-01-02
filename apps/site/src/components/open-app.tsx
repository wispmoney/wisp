import {BANK_SYNC_LIVE, SIGN_UP_OPEN} from 'astro:env/server';
import {ArrowUpRight, Clock3} from 'lucide-react';
import type {ComponentProps} from 'react';

import {Button, ButtonLink} from '@/components/core/button';

import {APP_URL, TO_APP, TO_DEMO} from '../addresses';

type Size = {size?: ComponentProps<typeof ButtonLink>['size']};
type Source = {source?: string};

function SignUpLink({size, source, children}: Size & Source & {children: string}) {
  return (
    <ButtonLink
      tone='ink'
      width='content'
      size={size}
      href={`${APP_URL}/signup${source ? `?ref=${source}` : ''}`}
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

export const SignUpButton = ({size, source}: Size & Source) =>
  SIGN_UP_OPEN ? (
    <SignUpLink size={size} source={source}>
      Sign up free
    </SignUpLink>
  ) : (
    <Closed size={size} until='Opening soon'>
      Sign up free
    </Closed>
  );

export const TryDemoButton = ({size}: Size) =>
  SIGN_UP_OPEN && (
    <ButtonLink tone='outlined' width='content' size={size} href={`${APP_URL}/demo`} {...TO_DEMO}>
      Try the demo
    </ButtonLink>
  );

export const PlusButton = ({source}: Source) =>
  BANK_SYNC_LIVE && SIGN_UP_OPEN ? (
    <SignUpLink source={source}>Get Plus</SignUpLink>
  ) : (
    <Closed until={BANK_SYNC_LIVE ? 'Opening soon' : 'Coming soon'}>Get Plus</Closed>
  );
