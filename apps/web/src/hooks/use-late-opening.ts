import {useLocation} from '@tanstack/react-router';
import {type RefObject, useEffect, useMemo, useRef} from 'react';

const PRESS_KEYS = ['Enter', ' '];

const isOtherThanPress = ({key}: KeyboardEvent, isOnOpener: boolean) =>
  !isOnOpener || !PRESS_KEYS.includes(key);

export function useLateOpening(
  opener: RefObject<HTMLElement | null>,
  isKeyElsewhere: (event: KeyboardEvent, isOnOpener: boolean) => boolean = isOtherThanPress,
) {
  const waiting = useRef<object | null>(null);
  const entry = useLocation({select: ({state}) => state.__TSR_index});
  const opening = useMemo(
    () => ({
      start: () => {
        const started = {};
        waiting.current = started;
        return () => waiting.current === started;
      },
      cancel: () => {
        waiting.current = null;
      },
      isWaiting: () => waiting.current !== null,
    }),
    [],
  );
  const {cancel} = opening;
  useEffect(() => cancel, [entry, cancel]);
  useEffect(() => {
    const goElsewhere = (event: Event) => {
      const isOnOpener =
        event.target instanceof Node && opener.current?.contains(event.target) === true;
      const isElsewhere =
        event instanceof KeyboardEvent ? isKeyElsewhere(event, isOnOpener) : !isOnOpener;
      if (isElsewhere) cancel();
    };
    const events = ['pointerdown', 'click', 'keydown', 'focusin'];
    for (const event of events) window.addEventListener(event, goElsewhere, {capture: true});
    return () => {
      for (const event of events) window.removeEventListener(event, goElsewhere, {capture: true});
    };
  }, [opener, isKeyElsewhere, cancel]);
  return opening;
}
