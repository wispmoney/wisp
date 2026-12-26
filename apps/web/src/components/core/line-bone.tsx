import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export function LineBone({className}: {className: string}) {
  return (
    <span
      className={cn(
        'block max-w-full shrink-0 rounded-full bg-surface motion-safe:animate-breathe',
        className,
      )}
    />
  );
}

export function WordsBone({children}: {children: ReactNode}) {
  return (
    <span className='relative'>
      <span className='invisible'>{children}</span>
      <span
        aria-hidden
        className='absolute inset-x-0 top-1/2 h-[0.7em] -translate-y-1/2 rounded-full bg-surface motion-safe:animate-breathe'
      />
    </span>
  );
}

export function WordBone({className}: {className: string}) {
  return (
    <span className={cn('block max-w-full', className)}>
      <span className='inline-block h-[0.7em] w-full rounded-full bg-surface motion-safe:animate-breathe' />
    </span>
  );
}
