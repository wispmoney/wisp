import {type ReactNode, useCallback, useLayoutEffect, useRef, useState} from 'react';

import {cn} from '@/utils/cn';
import {scrollerOf} from '@/utils/scroller-of';

type StepMovementProps = {
  step: string;
  home?: string;
  placesItself?: boolean;
  className?: string;
  children: ReactNode;
};

// Chromium: carries a running scroll on into new content, unless its box was gone for a moment.
function endRunningScroll(scroller: HTMLElement) {
  const {display} = scroller.style;
  scroller.style.display = 'none';
  void scroller.offsetHeight;
  scroller.style.display = display;
}

export function StepMovement({
  step,
  home,
  placesItself = false,
  className,
  children,
}: StepMovementProps) {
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
    const scroller = view.current;
    if (!hasMoved || !scroller) return;
    if (!isHome && !placesItself) endRunningScroll(scroller);
    scroller.scrollTop = isHome ? homeTop.current : 0;
  }, [step, hasMoved, isHome, placesItself]);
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
