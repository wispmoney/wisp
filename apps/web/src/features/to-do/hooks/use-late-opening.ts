import {useLocation} from '@tanstack/react-router';
import {type RefObject, useCallback, useEffect, useRef} from 'react';

const PRESS_KEYS = ['Enter', ' '];

export function useLateOpening(opener: RefObject<HTMLElement | null>) {
  const waiting = useRef<object | null>(null);
  const entry = useLocation({select: ({state}) => state.__TSR_index});
  const cancel = useCallback(() => {
    waiting.current = null;
  }, []);
  useEffect(() => cancel, [entry, cancel]);
  useEffect(() => {
    const goElsewhere = (event: Event) => {
      const isOnOpener = event.target instanceof Node && opener.current?.contains(event.target);
      const isOtherKey = event instanceof KeyboardEvent && !PRESS_KEYS.includes(event.key);
      if (!isOnOpener || isOtherKey) cancel();
    };
    const events = ['pointerdown', 'click', 'keydown', 'focusin'];
    for (const event of events) window.addEventListener(event, goElsewhere, {capture: true});
    return () => {
      for (const event of events) window.removeEventListener(event, goElsewhere, {capture: true});
    };
  }, [opener, cancel]);
  const start = () => {
    const opening = {};
    waiting.current = opening;
    return () => waiting.current === opening;
  };
  return {start, cancel, isWaiting: () => waiting.current !== null};
}
