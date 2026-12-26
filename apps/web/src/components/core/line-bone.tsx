import type {ReactNode} from 'react';

import {cn} from '@/utils/cn';

export function LineBone({className}: {className: string}) {
  return (
    <span
      className={cn(
        'block max-w-full shrink-0 rounded-full bg-bone motion-safe:animate-breathe',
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
        className='absolute inset-x-0 top-1/2 h-[0.7em] -translate-y-1/2 rounded-full bg-bone motion-safe:animate-breathe'
      />
    </span>
  );
}

export function WordBone(shape: {className: string} | {words: string}) {
  if ('words' in shape)
    return <span data-words={shape.words} className='word-bone motion-safe:animate-breathe' />;
  const {className} = shape;
  return (
    <span className={cn('block max-w-full', className)}>
      <span className='inline-block h-[0.7em] w-full rounded-full bg-bone motion-safe:animate-breathe' />
    </span>
  );
}

export function BoneOver({children}: {children: ReactNode}) {
  return (
    <span aria-hidden className='relative inline-flex max-w-full'>
      <span className='invisible flex min-w-0'>{children}</span>
      <span className='absolute inset-x-0 top-1/2 h-[0.7em] -translate-y-1/2 rounded-full bg-bone motion-safe:animate-breathe' />
    </span>
  );
}
