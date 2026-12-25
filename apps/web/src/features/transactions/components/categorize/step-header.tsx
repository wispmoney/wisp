import type {BankTransaction} from '@wisp/contracts';
import {ChevronDown} from 'lucide-react';
import type {ReactNode, Ref} from 'react';

import {Button} from '@/components/core/button';
import {Figure} from '@/components/core/figure';
import {SteadyIdentity} from '@/components/core/identity';
import {cn} from '@/utils/cn';

import {IdentityMark} from '../details/details-step';

const tone = (incoming: boolean) => (incoming ? 'text-positive' : 'text-ink');

export function StepHeader({
  payment,
  title,
  titleRef,
  figureRef,
  amount,
  incoming,
  children,
}: {
  payment: BankTransaction;
  title: string;
  titleRef: Ref<HTMLHeadingElement>;
  figureRef: Ref<HTMLParagraphElement>;
  amount: string | null;
  incoming: boolean;
  children: ReactNode;
}) {
  return (
    <SteadyIdentity
      mark={<IdentityMark transaction={payment} />}
      title={title}
      titleRef={titleRef}
      amountRef={figureRef}
      amount={
        amount && (
          <Figure size='figure' longest={{text: amount}} className={tone(incoming)}>
            {amount}
          </Figure>
        )
      }
    >
      {children}
    </SteadyIdentity>
  );
}

export function PaymentsButton({
  open,
  busy,
  controls,
  onPress,
  children,
}: {
  open: boolean;
  busy: boolean;
  controls: string;
  onPress: () => void;
  children: string;
}) {
  return (
    <Button
      variant='text'
      height='line'
      aria-expanded={open}
      aria-controls={controls}
      busy={busy}
      trailingIcon={
        <ChevronDown
          aria-hidden
          className={cn(
            'transition-transform duration-change ease-settle motion-reduce:transition-none',
            open && 'rotate-180',
          )}
        />
      }
      onClick={onPress}
    >
      {children}
    </Button>
  );
}

export function SlimBar({
  shown,
  title,
  amount,
  incoming,
  reason,
}: {
  shown: boolean;
  title: string;
  amount: string | null;
  incoming: boolean;
  reason: string | null;
}) {
  return (
    <div aria-hidden className='sticky top-0 z-20 h-0'>
      <div
        data-slim-bar
        className={cn(
          'absolute -inset-x-edge top-0 flex h-slim-bar items-center justify-between gap-3 border-b border-rule bg-paper px-edge font-text transition-opacity duration-press wide:-inset-x-6 wide:px-6',
          !shown && 'pointer-events-none opacity-0',
        )}
      >
        <span className='min-w-0 truncate text-row text-ink'>{reason ?? title}</span>
        {!reason && amount && (
          <span className={cn('shrink-0 text-amount tabular-nums', tone(incoming))}>{amount}</span>
        )}
      </div>
    </div>
  );
}
