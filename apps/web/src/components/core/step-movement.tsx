import {type ReactNode, useCallback, useLayoutEffect, useRef, useState} from 'react';

import {cn} from '@/utils/cn';
import {scrollerOf} from '@/utils/scroller-of';

type StepMovementProps = {step: string; home?: string; className?: string; children: ReactNode};

export function StepMovement({step, home, className, children}: StepMovementProps) {
  const [first, setFirst] = useState<string | null>(step);
  if (first !== null && first !== step) setFirst(null);
  const hasMoved = first === null;
  const isHome = step === home;
  const view = useRef<HTMLElement>(null);
  const homeTop = useRef(0);
  const placed = useCallback(
    (self: HTMLDivElement | null) => {
      view.current = self && scrollerOf(self);
      return () => {
        if (isHome && self) homeTop.current = scrollerOf(self)?.scrollTop ?? 0;
      };
    },
    [isHome],
  );
  useLayoutEffect(() => {
    if (hasMoved && view.current) view.current.scrollTop = isHome ? homeTop.current : 0;
  }, [step, hasMoved, isHome]);
  return (
    <div
      key={step}
      ref={placed}
      data-step
      className={cn(
        hasMoved &&
          'motion-safe:animate-in motion-safe:duration-change motion-safe:fade-in motion-safe:slide-in-from-right-3',
        className,
      )}
    >
      {children}
    </div>
  );
}
