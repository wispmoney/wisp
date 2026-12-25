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

type Walked = {trail: string[]; way: 'on' | 'back' | null};

function walkTo({trail}: Walked, step: string, home: string | undefined): Walked {
  if (step === home) return {trail: [step], way: 'back'};
  const earlier = trail.indexOf(step);
  if (earlier >= 0) return {trail: trail.slice(0, earlier + 1), way: 'back'};
  return {trail: [...trail, step], way: 'on'};
}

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
  home,
  placesItself = false,
  className,
  children,
}: StepMovementProps) {
  const [walked, setWalked] = useState<Walked>({trail: [step], way: null});
  if (walked.trail[walked.trail.length - 1] !== step) setWalked(walkTo(walked, step, home));
  const {way} = walked;
  const view = useRef<HTMLElement>(null);
  const tops = useRef(new Map<string, number>());
  const placed = useCallback(
    (self: HTMLDivElement | null) => {
      view.current = self && scrollerOf(self);
      return () => {
        if (self) tops.current.set(step, scrollerOf(self)?.scrollTop ?? 0);
      };
    },
    [step],
  );
  useLayoutEffect(() => {
    const scroller = view.current;
    if (!way || !scroller) return;
    if (way === 'back' || !placesItself) endRunningScroll(scroller);
    scroller.scrollTop = way === 'back' ? (tops.current.get(step) ?? 0) : 0;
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
