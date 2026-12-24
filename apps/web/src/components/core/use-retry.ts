import {type RefObject, useEffect, useRef, useState} from 'react';

const FOCUSABLE = 'a[href], button:not(:disabled, [tabindex="-1"]), [tabindex="0"]';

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
    const holders = new Set<EventTarget | null>();
    for (let holder = shown.parentElement; holder; holder = holder.parentElement)
      holders.add(holder);
    movedOn.current.abort();
    const moved = (movedOn.current = new AbortController());
    const onMove = ({target}: Event) => {
      if (!shown.contains(target as Node) && !holders.has(target)) moved.abort();
    };
    document.addEventListener('focusin', onMove, {signal: moved.signal});
    document.addEventListener('pointerdown', onMove, {signal: moved.signal});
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
