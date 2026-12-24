import type {BankTransaction} from '@wisp/contracts';
import {ChevronDown} from 'lucide-react';
import type {ReactNode, Ref} from 'react';

import {Button} from '@/components/core/button';
import {Figure} from '@/components/core/figure';
import {IDENTITY_MARK} from '@/components/core/identity';
import {LineBone, WordBone} from '@/components/core/line-bone';
import {cn} from '@/utils/cn';

import {IdentityMark} from '../details/details-step';

const HEADER = 'flex min-h-step-header flex-col items-center justify-center text-center font-text';
const LINES =
  'mt-1 flex min-h-step-lines w-full flex-col items-center text-identity-meta text-ink-quiet';
const FIGURE = '@container mt-3 flex min-h-figure-line w-full max-w-figure justify-center';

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
    <div role='group' aria-labelledby='categorize-merchant' className={HEADER}>
      <IdentityMark transaction={payment} />
      <h3
        ref={titleRef}
        id='categorize-merchant'
        tabIndex={-1}
        className='mt-3 line-clamp-2 font-display text-identity text-balance wrap-anywhere text-ink outline-none'
      >
        {title}
      </h3>
      <p ref={figureRef} className={FIGURE}>
        {amount && (
          <Figure size='figure' longest={{text: amount}} className={tone(incoming)}>
            {amount}
          </Figure>
        )}
      </p>
      <div className={LINES}>{children}</div>
    </div>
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
      className='min-h-0'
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

export function StepHeaderBones() {
  return (
    <div aria-hidden className={HEADER}>
      <LineBone className={IDENTITY_MARK} />
      <WordBone className='mt-3 w-40 text-identity' />
      <span className={cn(FIGURE, 'items-center')}>
        <WordBone className='w-36 text-figure' />
      </span>
      <span className={LINES}>
        <WordBone className='w-32' />
      </span>
    </div>
  );
}
