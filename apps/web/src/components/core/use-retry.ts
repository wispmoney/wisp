import {type RefObject, useEffect, useRef, useState} from 'react';

import {canTakeFocusBack, isShown} from '@/utils/is-shown';

const FOCUSABLE =
  ':is(a[href], button, input, select, textarea, [tabindex="0"]):not(:disabled, [tabindex="-1"])';

const follows = (from: Element, element: Element) =>
  !from.contains(element) &&
  Boolean(from.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);

export function placeOf(shown: HTMLElement) {
  const around = shown.closest('[data-layer]') ?? document;
  const focusable = () => [...around.querySelectorAll<HTMLElement>(FOCUSABLE)].filter(isShown);
  const all = focusable();
  const next = all.find((element) => follows(shown, element));
  const before = all.filter((element) => follows(element, shown)).pop();
  const section = shown.closest('section[aria-label]');
  const name = section?.getAttribute('aria-label') ?? null;
  const isInSection = (element: Element) =>
    name !== null && element.closest('section[aria-label]')?.getAttribute('aria-label') === name;
  const startsSection = section !== null && !(before && section.contains(before));
  return () => {
    const first = startsSection && focusable().find(isInSection);
    if (first) return first;
    if (!canTakeFocusBack(before)) return next;
    return focusable().find((element) => follows(before, element)) ?? before;
  };
}

export function useFollowFocus(successorOf: typeof placeOf = placeOf) {
  const onGone = useRef<(() => void) | null>(null);
  const movedOn = useRef(new AbortController());
  useEffect(() => () => onGone.current?.(), []);

  const followFocus = (
    shown: HTMLElement,
    onLanded?: (landed: HTMLElement | undefined) => void,
  ) => {
    const successor = successorOf(shown);
    movedOn.current.abort();
    const moved = (movedOn.current = new AbortController());
    const onPress = ({target}: Event) => {
      if (!shown.contains(target as Node)) moved.abort();
    };
    const onFocus = ({target}: Event) => {
      const control = (target as Element).closest(FOCUSABLE);
      if (control && !shown.contains(control) && !control.contains(shown)) moved.abort();
    };
    document.addEventListener('pointerdown', onPress, {signal: moved.signal});
    document.addEventListener('focusin', onFocus, {signal: moved.signal});
    onGone.current = () =>
      requestAnimationFrame(() => {
        const landed = moved.signal.aborted ? undefined : successor();
        moved.abort();
        landed?.focus({preventScroll: true});
        onLanded?.(landed);
      });
  };
  return followFocus;
}

export function useRetry(
  failed: RefObject<HTMLElement | null>,
  retry: () => unknown,
  successorOf: (shown: HTMLElement) => () => HTMLElement | undefined = placeOf,
) {
  const [retrying, setRetrying] = useState(false);
  const [tries, setTries] = useState(0);
  const followFocus = useFollowFocus(successorOf);
  const start = async () => {
    followFocus(failed.current!);
    setRetrying(true);
    try {
      await retry();
    } finally {
      setRetrying(false);
      setTries((last) => last + 1);
    }
  };
  return {retrying, tries, retry: () => void start()};
}
