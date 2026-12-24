import {type RefObject, useState} from 'react';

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
  const start = async () => {
    const shown = failed.current!;
    const successor = placeOf(shown);
    let movedOn = false;
    const holders = new Set<EventTarget | null>();
    for (let holder = shown.parentElement; holder; holder = holder.parentElement)
      holders.add(holder);
    const onFocus = (event: FocusEvent) => {
      if (!shown.contains(event.target as Node) && !holders.has(event.target)) movedOn = true;
    };
    document.addEventListener('focusin', onFocus);
    setRetrying(true);
    try {
      await retry();
    } finally {
      setRetrying(false);
      setTries((last) => last + 1);
      requestAnimationFrame(() => {
        document.removeEventListener('focusin', onFocus);
        if (shown.isConnected || movedOn) return;
        successor()?.focus({preventScroll: true});
      });
    }
  };
  return {retrying, tries, retry: () => void start()};
}
