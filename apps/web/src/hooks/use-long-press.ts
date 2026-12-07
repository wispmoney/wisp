import {type PointerEvent, type SyntheticEvent, useEffect, useRef} from 'react';

const HOLD_MS = 450;

/**
 * A finger held still on an element for about 450ms. Lifting it sooner is an ordinary touch, and so is moving it: the
 * browser cancels the pointer once the finger starts to scroll.
 * Mice and pens never count: they have hover and Shift for what a long press does.
 */
export function useLongPress(onLongPress: () => void) {
  const timer = useRef<number | null>(null);
  const fired = useRef(false);
  const cancel = () => {
    if (timer.current !== null) window.clearTimeout(timer.current);
    timer.current = null;
  };
  useEffect(() => cancel, []);

  return {
    handlers: {
      onPointerDown: (event: PointerEvent) => {
        // iOS sends a click after a long press and Android doesn't, so a flag left from the last one goes here.
        fired.current = false;
        cancel();
        if (event.pointerType !== 'touch') return;
        timer.current = window.setTimeout(() => {
          timer.current = null;
          fired.current = true;
          onLongPress();
        }, HOLD_MS);
      },
      onPointerUp: cancel,
      onPointerCancel: cancel,
      onPointerLeave: cancel,
      // Android opens its context menu on a long press, over the row that was just picked.
      onContextMenu: (event: SyntheticEvent) => {
        if (fired.current || timer.current !== null) event.preventDefault();
      },
    },
    /** Whether this click ends a long press, which already acted. */
    endsLongPress: () => {
      const ended = fired.current;
      fired.current = false;
      return ended;
    },
  };
}
