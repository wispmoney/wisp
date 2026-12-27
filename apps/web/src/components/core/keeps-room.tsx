import {type ReactNode, type RefObject, useLayoutEffect, useRef} from 'react';

import {cn} from '@/utils/cn';

import {HOLDS_FOCUS} from './text-look';

export function KeepsRoom({
  gone,
  instead,
  returnTo,
  children,
}: {
  gone: boolean;
  children: ReactNode;
} & (
  | {instead: string; returnTo?: undefined}
  | {instead?: undefined; returnTo: RefObject<HTMLElement | null>}
)) {
  const room = useRef<HTMLSpanElement>(null);
  const words = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (gone && room.current!.matches(':focus-within'))
      (returnTo ?? words).current?.focus({preventScroll: true});
  }, [gone, returnTo]);
  return (
    <span className='relative shrink-0'>
      <span
        ref={room}
        aria-hidden={gone || undefined}
        inert={gone}
        className={cn('block', gone && 'invisible')}
      >
        {children}
      </span>
      {gone && instead && (
        <span
          ref={words}
          role='status'
          tabIndex={-1}
          className={cn(
            HOLDS_FOCUS,
            'absolute inset-y-0 right-0 flex items-center font-text text-detail whitespace-nowrap text-ink-quiet',
          )}
        >
          {instead}
        </span>
      )}
    </span>
  );
}
