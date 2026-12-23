import {type PointerEvent, type SyntheticEvent, useEffect, useRef} from 'react';

const HOLD_MS = 450;
const STILL_WITHIN = 10;

export function useLongPress(onLongPress: (held: HTMLElement) => void) {
  const stopHold = useRef<(() => void) | null>(null);
  const start = useRef({x: 0, y: 0});
  const fired = useRef(false);
  const cancel = () => stopHold.current?.();
  useEffect(() => cancel, []);

  const hold = (held: HTMLElement) => {
    const timer = window.setTimeout(() => {
      cancel();
      fired.current = true;
      onLongPress(held);
    }, HOLD_MS);
    const anotherFinger = (event: globalThis.PointerEvent) => {
      if (!event.isPrimary) cancel();
    };
    window.addEventListener('pointerdown', anotherFinger, true);
    window.addEventListener('scroll', cancel, true);
    window.addEventListener('blur', cancel);
    stopHold.current = () => {
      stopHold.current = null;
      window.clearTimeout(timer);
      window.removeEventListener('pointerdown', anotherFinger, true);
      window.removeEventListener('scroll', cancel, true);
      window.removeEventListener('blur', cancel);
    };
  };

  return {
    handlers: {
      onPointerDown: (event: PointerEvent<HTMLElement>) => {
        // iOS: sends a click after a long press, where Android sends none.
        fired.current = false;
        cancel();
        if (event.pointerType !== 'touch' || !event.isPrimary) return;
        start.current = {x: event.clientX, y: event.clientY};
        hold((event.target as Element).closest('button') ?? event.currentTarget);
      },
      onPointerMove: (event: PointerEvent) => {
        const {x, y} = start.current;
        if (Math.hypot(event.clientX - x, event.clientY - y) > STILL_WITHIN) cancel();
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      // Android: opens its context menu on a long press, over the row that was just picked.
      onContextMenu: (event: SyntheticEvent) => {
        if (fired.current || stopHold.current) event.preventDefault();
      },
    },
    endsLongPress: () => {
      const ended = fired.current;
      fired.current = false;
      return ended;
    },
  };
}
