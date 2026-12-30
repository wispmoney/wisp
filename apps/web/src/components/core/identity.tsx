import {type ReactNode, type Ref, useId} from 'react';

import {cn} from '@/utils/cn';

import {WAITING_SHAPE} from './bone-look';
import {WordBone} from './line-bone';

const IDENTITY = 'flex flex-col items-center text-center font-text text-balance';
const IDENTITY_TITLE = 'font-display text-identity wrap-anywhere text-ink';
const CUT_AFTER_TWO = 'line-clamp-2 px-3';
export const IDENTITY_MARK = 'size-identity-mark wide:size-identity-mark-wide';

export function MarkRoom({className, children}: {className?: string; children: ReactNode}) {
  return (
    <span data-mark-room className={cn('flex w-full justify-center pt-2 pb-3', className)}>
      <span className='flex'>{children}</span>
    </span>
  );
}

type IdentityProps = {
  kind?: {icon: ReactNode; label: string};
  mark: ReactNode;
  title: ReactNode;
  caption?: ReactNode;
  amount?: ReactNode;
};

export function Identity({kind, mark, title, caption, amount}: IdentityProps) {
  return (
    <div className={IDENTITY}>
      {kind && (
        <p className='flex max-w-full items-center justify-center gap-1.5 text-identity-meta wrap-anywhere text-ink-quiet [&_svg]:size-4 [&_svg]:shrink-0 [&_svg]:icon-stroke'>
          {kind.icon}
          {kind.label}
        </p>
      )}
      <MarkRoom>{mark}</MarkRoom>
      <h3 className={cn(IDENTITY_TITLE, CUT_AFTER_TWO)}>{title}</h3>
      {caption && (
        <p className='mt-0.5 text-identity-meta wrap-anywhere text-ink-quiet'>{caption}</p>
      )}
      {amount && (
        <p className='@container my-5 flex w-full max-w-figure justify-center'>{amount}</p>
      )}
    </div>
  );
}

const MarkBone = () => (
  <span className={cn(IDENTITY_MARK, 'rounded-full bg-surface', WAITING_SHAPE)} />
);

export function IdentityBones() {
  return (
    <div className={IDENTITY}>
      <MarkRoom>
        <MarkBone />
      </MarkRoom>
      <WordBone className='w-40 text-identity' />
      <WordBone className='mt-0.5 w-32 text-identity-meta' />
      <WordBone className='my-5 w-36 text-figure wide:text-figure-wide' />
    </div>
  );
}

const STEADY = cn(
  IDENTITY,
  'min-h-steady-identity justify-end pt-2 low:min-h-low-identity low:[&>[data-mark-room]]:hidden',
);
const STEADY_FIGURE = 'mt-2 flex min-h-figure-line w-full justify-center';
const STEADY_BELOW =
  'mt-3 flex min-h-identity-below w-full flex-col items-center text-identity-meta text-ink-quiet';

type SteadyIdentityProps = {
  mark: ReactNode;
  title: string;
  titleRef?: Ref<HTMLHeadingElement>;
  wholeTitle?: boolean;
  amount: ReactNode;
  amountRef?: Ref<HTMLParagraphElement>;
  children: ReactNode;
};

export function SteadyIdentity({
  mark,
  title,
  titleRef,
  wholeTitle = false,
  amount,
  amountRef,
  children,
}: SteadyIdentityProps) {
  const titleId = useId();
  return (
    <div role='group' aria-labelledby={titleId} className={STEADY}>
      <MarkRoom className='pt-0'>{mark}</MarkRoom>
      <h3
        ref={titleRef}
        id={titleId}
        tabIndex={-1}
        className={cn(
          IDENTITY_TITLE,
          'outline-none',
          !wholeTitle && [CUT_AFTER_TWO, 'low:line-clamp-1'],
        )}
      >
        {title}
      </h3>
      <p ref={amountRef} className={cn('@container max-w-figure', STEADY_FIGURE)}>
        {amount}
      </p>
      <div className={STEADY_BELOW}>{children}</div>
    </div>
  );
}

export function SteadyIdentityBones() {
  return (
    <div aria-hidden className={STEADY}>
      <MarkRoom className='pt-0'>
        <MarkBone />
      </MarkRoom>
      <WordBone className='w-40 text-identity' />
      <span className={cn(STEADY_FIGURE, 'items-center')}>
        <WordBone className='w-36 text-figure wide:text-figure-wide' />
      </span>
      <span className={STEADY_BELOW}>
        <WordBone className='w-32' />
      </span>
    </div>
  );
}
