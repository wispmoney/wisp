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
  const isEarly = ({detail, clientX, clientY, currentTarget}: MouseEvent<HTMLElement>) => {
    if (!way || detail === 0) return false;
    const {step: pressedStep, x, y} = lastPress.current ?? {step, x: 0, y: 0};
    const isSecondOfDouble =
      detail > 1 && pressedStep !== step && Math.hypot(clientX - x, clientY - y) < SAME_SPOT;
    const isArriving = currentTarget.getAnimations().some((one) => one instanceof CSSAnimation);
    return isSecondOfDouble || isArriving;
  };
  const ignoreEarlyPress = (event: MouseEvent<HTMLElement>) => {
    if (isEarly(event)) {
      event.preventDefault();
      event.stopPropagation();
    } else if (event.type === 'click')
      lastPress.current = {step, x: event.clientX, y: event.clientY};
  };
  return (
    <div
      key={step}
      ref={placed}
      data-step
      onMouseDownCapture={ignoreEarlyPress}
      onClickCapture={ignoreEarlyPress}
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
