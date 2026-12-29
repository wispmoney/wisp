import {type KeyboardEvent, type MouseEvent, useRef} from 'react';

const PRESS_KEYS = ['Enter', ' '];

export function useIgnoresPressBegunWhile(locked: boolean) {
  const ignored = useRef<string | null>(null);
  const endKeyPress = () => {
    if (ignored.current !== 'pointer') ignored.current = null;
  };
  return {
    onPointerDownCapture: () => {
      ignored.current = locked ? 'pointer' : null;
    },
    onKeyDownCapture: ({key, repeat}: KeyboardEvent) => {
      if (!repeat && PRESS_KEYS.includes(key)) ignored.current = locked ? key : null;
    },
    onKeyUpCapture: ({key}: KeyboardEvent) => {
      if (key === 'Enter') endKeyPress();
    },
    onBlurCapture: endKeyPress,
    onClickCapture: (event: MouseEvent) => {
      // Browsers: a click has a count only when a pointer made it, and Space clicks when it is let go.
      const isByPointer = event.detail > 0;
      if (ignored.current === null || isByPointer !== (ignored.current === 'pointer')) return;
      if (ignored.current !== 'Enter') ignored.current = null;
      if (locked) return;
      event.preventDefault();
      event.stopPropagation();
    },
  };
}
