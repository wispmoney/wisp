import {type RefObject, useEffect, useRef, useState} from 'react';

const FOCUSABLE =
  ':is(a[href], button, input, select, textarea, [tabindex="0"]):not(:disabled, [tabindex="-1"])';

const follows = (from: Element, element: Element) =>
  !from.contains(element) &&
  Boolean(from.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING);

function placeOf(shown: HTMLElement) {
  const section = shown.closest('section');
  const around = shown.closest('[data-layer]') ?? document;
  const focusable = () =>
    [...around.querySelectorAll<HTMLElement>(FOCUSABLE)].filter((element) =>
      element.checkVisibility({visibilityProperty: true}),
    );
  const all = focusable();
  const next = all.find((element) => follows(shown, element));
  const before = all.filter((element) => follows(element, shown)).pop();
  return () => {
    if (section?.isConnected) {
      const inSection = section.querySelector<HTMLElement>(FOCUSABLE);
      if (inSection) return inSection;
    }
    if (!before?.isConnected) return next;
    return focusable().find((element) => follows(before, element)) ?? before;
  };
}

export function useRetry(failed: RefObject<HTMLElement | null>, retry: () => unknown) {
  const [retrying, setRetrying] = useState(false);
  const [tries, setTries] = useState(0);
  const onGone = useRef<(() => void) | null>(null);
  const movedOn = useRef(new AbortController());
  useEffect(() => () => onGone.current?.(), []);

  const followFocus = (shown: HTMLElement) => {
    const successor = placeOf(shown);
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
        if (!moved.signal.aborted) successor()?.focus({preventScroll: true});
        moved.abort();
      });
  };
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
