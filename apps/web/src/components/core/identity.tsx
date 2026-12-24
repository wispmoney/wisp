import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

import {WordBone} from './line-bone';

const IDENTITY = 'flex flex-col items-center text-center font-text';
export const IDENTITY_MARK = 'size-identity-mark wide:size-identity-mark-wide';

export function MarkRoom({className, children}: {className?: string; children: ReactNode}) {
  return (
    <span className={cn('flex w-full justify-center pt-2 pb-3', className)}>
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
      <h3 className='line-clamp-2 font-display text-identity wrap-anywhere text-ink'>{title}</h3>
      {caption && (
        <p className='mt-0.5 text-identity-meta wrap-anywhere text-ink-quiet'>{caption}</p>
      )}
      {amount && (
        <p className='@container my-5 flex w-full max-w-figure justify-center'>{amount}</p>
      )}
    </div>
  );
}

export function IdentityBones() {
  return (
    <div className={IDENTITY}>
      <MarkRoom>
        <span
          className={cn(IDENTITY_MARK, 'rounded-full bg-surface motion-safe:animate-breathe')}
        />
      </MarkRoom>
      <WordBone className='w-40 text-identity' />
      <WordBone className='mt-0.5 w-32 text-identity-meta' />
      <WordBone className='my-5 w-36 text-figure wide:text-figure-wide' />
    </div>
  );
}
