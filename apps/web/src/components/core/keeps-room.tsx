import {type ReactNode, type RefObject, useLayoutEffect, useRef} from 'react';

import {cn} from '@/utils/cn';

export function KeepsRoom({
  gone,
  returnTo,
  children,
}: {
  gone: boolean;
  returnTo: RefObject<HTMLElement | null>;
  children: ReactNode;
}) {
  const room = useRef<HTMLSpanElement>(null);
  useLayoutEffect(() => {
    if (gone && room.current!.matches(':focus-within'))
      returnTo.current?.focus({preventScroll: true});
  }, [gone, returnTo]);
  return (
    <span
      ref={room}
      aria-hidden={gone || undefined}
      inert={gone}
      className={cn('block shrink-0', gone && 'invisible')}
    >
      {children}
    </span>
  );
}
