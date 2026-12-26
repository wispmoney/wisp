import {useRouter} from '@tanstack/react-router';
import {useCallback, useEffect, useRef} from 'react';

import {isShown} from '@/utils/is-shown';
import {entryKey} from '@/utils/page-scroller';

type Opener = {currentTarget: EventTarget | null};
type Remembered = {entry: string; name: string; nth: number};

const WAIT_MS = 3000;
const PRESSED = 'button, a[href]';
const nameOf = (element: Element) =>
  (element.getAttribute('aria-label') ?? element.textContent).trim();
const namedAlike = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(PRESSED)].filter(
    (element) => isShown(element) && nameOf(element) === name,
  );

export function useReturnFocus(fallback: string) {
  const router = useRouter();
  const opened = useRef<Remembered | null>(null);
  useEffect(() => {
    let stop: (() => void) | undefined;
    const unsubscribe = router.subscribe('onRendered', ({toLocation, pathChanged}) => {
      const from = opened.current;
      if (!pathChanged || !from || entryKey(toLocation) !== from.entry) return;
      opened.current = null;
      stop?.();
      stop = focusOnceShown(from, fallback);
    });
    return () => {
      unsubscribe();
      stop?.();
    };
  }, [fallback, router]);
  return useCallback(
    (event?: Opener) => {
      const opener = event?.currentTarget;
      if (!(opener instanceof HTMLElement)) return;
      const name = nameOf(opener);
      const nth = Math.max(0, namedAlike(name).indexOf(opener));
      opened.current = {entry: entryKey(router.state.location), name, nth};
    },
    [router],
  );
}

function focusOnceShown({name, nth}: Remembered, fallback: string) {
  const attempt = (isLast: boolean) => {
    const alike = namedAlike(name);
    const target = alike[nth] ?? (isLast ? (alike[0] ?? namedAlike(fallback)[0]) : undefined);
    target?.focus({preventScroll: true});
    return target !== undefined;
  };
  if (attempt(false)) return undefined;
  const observer = new MutationObserver(() => attempt(false) && stop());
  const timer = window.setTimeout(() => {
    attempt(true);
    stop();
  }, WAIT_MS);
  const stop = () => {
    window.clearTimeout(timer);
    observer.disconnect();
    document.removeEventListener('focusin', stop);
    document.removeEventListener('pointerdown', stop);
  };
  observer.observe(document.body, {childList: true, subtree: true});
  document.addEventListener('focusin', stop);
  document.addEventListener('pointerdown', stop);
  return stop;
}
