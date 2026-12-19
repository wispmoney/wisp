import {type PointerEvent, type SyntheticEvent, useEffect, useRef} from 'react';

const HOLD_MS = 450;

// https://www.w3.org/TR/pointerevents3/#the-pointercancel-event: a browser cancels the pointer once the finger starts
// to scroll.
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
        // iOS: sends a click after a long press, where Android sends none.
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
      // Android: opens its context menu on a long press, over the row that was just picked.
      onContextMenu: (event: SyntheticEvent) => {
        if (fired.current || timer.current !== null) event.preventDefault();
      },
    },
    endsLongPress: () => {
      const ended = fired.current;
      fired.current = false;
      return ended;
    },
  };
}
