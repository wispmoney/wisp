import {
  type MouseEvent,
  type ReactNode,
  useCallback,
  useLayoutEffect,
  useRef,
  useState,
} from 'react';

import {cn} from '@/utils/cn';
import {scrollerOf} from '@/utils/scroller-of';

type StepMovementProps = {
  step: string;
  place: number;
  placesItself?: boolean;
  className?: string;
  children: ReactNode;
};

const SAME_SPOT = 20;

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
    scroller.scrollTop = tops.current.get(step) ?? 0;
  }, [step, way, placesItself]);
  const lastPress = useRef<{step: string; x: number; y: number} | null>(null);
  const ignoreSecondOfDouble = (event: MouseEvent<HTMLElement>) => {
    const {detail, clientX, clientY} = event;
    const last = lastPress.current;
    const openedStep = last !== null && last.step !== step;
    if (detail === 2 && openedStep && Math.hypot(clientX - last.x, clientY - last.y) < SAME_SPOT) {
      event.preventDefault();
      event.stopPropagation();
    } else if (event.type === 'click') lastPress.current = {step, x: clientX, y: clientY};
  };
  return (
    <div
      key={step}
      ref={placed}
      data-step
      onMouseDownCapture={ignoreSecondOfDouble}
      onClickCapture={ignoreSecondOfDouble}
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
