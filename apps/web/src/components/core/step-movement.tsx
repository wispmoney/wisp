import {
  type ReactNode,
  useCallback,
  useEffect,
  useEffectEvent,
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
const TAKES_FOCUS = 'h2, h3, h4, input, button, a[href]';

function takeLostFocus(step: HTMLElement) {
  const focused = document.querySelector(':focus');
  if (focused && !focused.contains(step)) return;
  const place = step.querySelector<HTMLElement>(TAKES_FOCUS);
  if (place?.matches('h2, h3, h4')) place.tabIndex = -1;
  place?.focus({preventScroll: true});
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
  const box = useRef<HTMLElement>(null);
  const view = useRef<HTMLElement>(null);
  const tops = useRef(new Map<string, number>());
  const placed = useCallback(
    (self: HTMLDivElement | null) => {
      box.current = self;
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
  useEffect(() => {
    if (!way) return;
    const frame = requestAnimationFrame(() => box.current && takeLostFocus(box.current));
    return () => cancelAnimationFrame(frame);
  }, [step, way]);
  const lastPress = useRef<{step: string; x: number; y: number} | null>(null);
  const ignoreSecondOfDouble = useEffectEvent((event: MouseEvent) => {
    const {type, detail, clientX: x, clientY: y, target} = event;
    const last = lastPress.current;
    const openedStep = last !== null && last.step !== step;
    if (detail === 2 && openedStep && Math.hypot(x - last.x, y - last.y) < SAME_SPOT) {
      event.preventDefault();
      event.stopImmediatePropagation();
    } else if (type === 'click')
      lastPress.current = box.current?.contains(target as Node) ? {step, x, y} : null;
  });
  useEffect(() => {
    const press = (event: MouseEvent) => ignoreSecondOfDouble(event);
    window.addEventListener('mousedown', press, true);
    window.addEventListener('click', press, true);
    return () => {
      window.removeEventListener('mousedown', press, true);
      window.removeEventListener('click', press, true);
    };
  }, []);
  return (
    <div
      key={step}
      ref={placed}
      data-step
      className={cn(
        'min-w-0 grid-cols-1 [&_:is(h2,h3,h4)]:outline-none',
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
