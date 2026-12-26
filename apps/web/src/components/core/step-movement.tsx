import {type ReactNode, useCallback, useLayoutEffect, useRef, useState} from 'react';

import {cn} from '@/utils/cn';
import {listScrollerIn, scrollerOf} from '@/utils/scroller-of';

type StepMovementProps = {
  step: string;
  place: number;
  placesItself?: boolean;
  className?: string;
  children: ReactNode;
};

const MOVES_IN = {
  on: 'motion-safe:slide-in-from-right-3',
  back: 'motion-safe:slide-in-from-left-3',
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
  place,
  placesItself = false,
  className,
  children,
}: StepMovementProps) {
  const [shown, setShown] = useState<{
    step: string;
    place: number;
    way: keyof typeof MOVES_IN | null;
  }>({step, place, way: null});
  if (shown.step !== step) setShown({step, place, way: place < shown.place ? 'back' : 'on'});
  const {way} = shown;
  const view = useRef<HTMLElement>(null);
  const tops = useRef(new Map<string, {page: number; list: number}>());
  const placed = useCallback(
    (self: HTMLDivElement | null) => {
      view.current = self && scrollerOf(self);
      return () => {
        if (self)
          tops.current.set(step, {
            page: scrollerOf(self)?.scrollTop ?? 0,
            list: listScrollerIn(self)?.scrollTop ?? 0,
          });
      };
    },
    [step],
  );
  useLayoutEffect(() => {
    const scroller = view.current;
    if (!way || !scroller) return;
    if (way === 'back' || !placesItself) endRunningScroll(scroller);
    const seen = tops.current.get(step);
    scroller.scrollTop = seen?.page ?? 0;
    const list = listScrollerIn(scroller);
    if (list && seen) list.scrollTop = seen.list;
  }, [step, way, placesItself]);
  return (
    <div
      key={step}
      ref={placed}
      data-step
      className={cn(
        way && [
          'motion-safe:animate-in motion-safe:duration-change motion-safe:fade-in',
          MOVES_IN[way],
        ],
        className,
      )}
    >
      {children}
    </div>
  );
}
