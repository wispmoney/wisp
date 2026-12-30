import {canTakeFocusBack} from './is-shown';

type Find = () => HTMLElement | null | undefined;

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
  observer.observe(document.body, {childList: true, subtree: true});
  document.addEventListener('focusin', moveOn);
  document.addEventListener('pointerdown', stop);
  window.addEventListener('popstate', stop);
  return stop;
}

export function awaitOpener(find: Find) {
  const standIn = find();
  if (canTakeFocusBack(standIn) && !isStandIn(standIn)) return;
  untilMovedOn(
    () => {
      const opener = find();
      if (!canTakeFocusBack(opener) || isStandIn(opener)) return false;
      opener.focus({preventScroll: true});
      return true;
    },
    {standIn},
  );
}

export function returnFocusTo(find: Find, options?: FocusOptions) {
  const target = find();
  if (canTakeFocusBack(target)) target.focus(options);
  awaitOpener(find);
}
