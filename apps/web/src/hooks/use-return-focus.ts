import {type ParsedLocation, useRouter} from '@tanstack/react-router';
import {useCallback, useEffect, useRef} from 'react';

import {canTakeFocusBack, isShown} from '@/utils/is-shown';
import {entryKey} from '@/utils/page-scroller';

export type Opener = {currentTarget: EventTarget | null};
type Remembered = {name: string; nth: number};
type Move = {fromLocation?: ParsedLocation; toLocation: ParsedLocation};

const WAIT_MS = 3000;
const PRESSED = 'button, a[href]';
const nameOf = (element: Element) =>
  (
    element.getAttribute('data-returns-as') ??
    element.getAttribute('aria-label') ??
    element.textContent
  ).trim();
const namedAlike = (name: string) =>
  [...document.querySelectorAll<HTMLElement>(PRESSED)].filter(
    (element) => isShown(element) && nameOf(element) === name,
  );

function rememberedAs(opener: HTMLElement): Remembered {
  const name = nameOf(opener);
  return {name, nth: Math.max(0, namedAlike(name).indexOf(opener))};
}

export function openerFinder(opener: HTMLElement) {
  const {name, nth} = rememberedAs(opener);
  return () => (canTakeFocusBack(opener) ? opener : namedAlike(name)[nth]);
}

const never = () => false;

export function useReturnFocus(fallback: string, returnsToOpener: (move: Move) => boolean = never) {
  const router = useRouter();
  const openers = useRef(new Map<string, Remembered>());
  useEffect(() => {
    let stop: (() => void) | undefined;
    const unsubscribe = router.subscribe('onRendered', ({pathChanged, ...move}) => {
      if (!pathChanged) return;
      const entry = entryKey(move.toLocation);
      const opener = openers.current.get(entry);
      openers.current.delete(entry);
      if (!opener && !returnsToOpener(move)) return;
      stop?.();
      stop = focusOnceShown(opener ?? {name: fallback, nth: 0}, fallback);
    });
    return () => {
      unsubscribe();
      stop?.();
    };
  }, [fallback, returnsToOpener, router]);
  return useCallback(
    (event?: Opener) => {
      const opener = event?.currentTarget;
      if (!(opener instanceof HTMLElement)) return;
      openers.current.set(entryKey(router.state.location), rememberedAs(opener));
    },
    [router],
  );
}

function focusOnceShown({name, nth}: Remembered, fallback: string) {
  const attempt = (isLast: boolean) => {
    const alike = namedAlike(name);
    const instead = () =>
      alike[0] ??
      namedAlike(fallback)[0] ??
      document.querySelector<HTMLElement>('main [data-return-fallback]');
    const target = alike[nth] ?? (isLast ? instead() : undefined);
    target?.focus({preventScroll: true});
    return Boolean(target);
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
