import {canTakeFocusBack} from './is-shown';
import {onReaderInput} from './on-reader-input';
import {bringIntoView} from './page-scroller';

type LateOpener = HTMLElement | null | (() => HTMLElement | null | undefined);

const isStandIn = (element: Element) => element.matches('[data-details-fallback]');

export function untilMovedOn(
  attempt: () => boolean,
  {standIn, onStop}: {standIn?: Element | null; onStop?: () => void} = {},
) {
  const stop = () => {
    observer.disconnect();
    document.removeEventListener('focusin', moveOn);
    document.removeEventListener('pointerdown', stop);
    window.removeEventListener('popstate', stop);
    onStop?.();
  };
  const moveOn = ({target}: FocusEvent) => {
    if (target !== standIn) stop();
  };
  const observer = new MutationObserver(() => {
    if (attempt()) stop();
  });
  observer.observe(document.body, {
    childList: true,
    subtree: true,
    attributeFilter: ['aria-busy'],
  });
  document.addEventListener('focusin', moveOn);
  document.addEventListener('pointerdown', stop);
  window.addEventListener('popstate', stop);
  return stop;
}

const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End', ' '];

const mayScroll = (event: Event) =>
  !(event instanceof KeyboardEvent) || SCROLL_KEYS.includes(event.key);

const isLoading = () => document.querySelector('main [aria-busy=true]') !== null;

export function awaitOpener(opener: LateOpener) {
  if (typeof opener !== 'function') return;
  const standIn = opener();
  if ((canTakeFocusBack(standIn) && !isStandIn(standIn)) || !isLoading()) return;
  let hasScrolled = false;
  const stopListening = onReaderInput((event) => {
    if (mayScroll(event)) hasScrolled = true;
  });
  untilMovedOn(
    () => {
      const listed = opener();
      if (!canTakeFocusBack(listed) || isStandIn(listed)) return !isLoading();
      listed.focus({preventScroll: true});
      if (!hasScrolled) bringIntoView(listed);
      return true;
    },
    {standIn, onStop: stopListening},
  );
}

export function returnFocusTo(opener: LateOpener, options?: FocusOptions) {
  const target = typeof opener === 'function' ? opener() : opener;
  if (canTakeFocusBack(target)) target.focus(options);
  awaitOpener(opener);
}
