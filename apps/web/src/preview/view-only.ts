import {notice} from '@/components/core/notice';
import {NAV_ITEMS} from '@/components/shell/nav-items';

const SCREENS: readonly (string | null)[] = NAV_ITEMS.map(({to}) => to);
const HINT = 'view-only';
const CONTROL = 'a, button, input, select, textarea, label, summary, [role], [tabindex]';
const CLICKED_BY_ENTER = 'a, button, summary';
const FIELDS = 'input, select, textarea';
const SCROLLS = '[data-page-scroller], [role=group], main, nav, header';
const NOTICES = '[data-notices]';
const MOVES_FOCUS = ['Tab', 'Shift', 'Escape'];
const SCROLL_KEYS = ['ArrowUp', 'ArrowDown', 'PageUp', 'PageDown', 'Home', 'End'];

const controlOf = (event: Event) => {
  const control = event.target instanceof Element ? event.target.closest(CONTROL) : null;
  return control?.matches(SCROLLS) || control?.closest(NOTICES) ? null : control;
};
const opensScreen = (control: Element) =>
  control instanceof HTMLAnchorElement && SCREENS.includes(control.getAttribute('href'));

const stop = (event: Event) => {
  event.preventDefault();
  event.stopImmediatePropagation();
};
const hint = () => void notice('Try the demo to use it', {id: HINT});
export const closeHint = () => notice.close(HINT);

const pressedToUse = (event: Event) => {
  const control = controlOf(event);
  return control && !opensScreen(control) ? control : null;
};

function pressKey(event: KeyboardEvent) {
  if (MOVES_FOCUS.includes(event.key)) return;
  const control = controlOf(event);
  if (event.key === 'Enter' && control?.matches(CLICKED_BY_ENTER)) return;
  if (!control && SCROLL_KEYS.includes(event.key)) return;
  event.stopImmediatePropagation();
  if (!control || event.ctrlKey || event.metaKey || event.altKey) return;
  if (![' ', 'Enter'].includes(event.key) && !control.matches(FIELDS)) return;
  event.preventDefault();
  if (!opensScreen(control)) hint();
}

function click(event: MouseEvent) {
  const control = controlOf(event);
  if (!control) return;
  const opensElsewhere = event.button > 0 || event.ctrlKey || event.metaKey || event.shiftKey;
  if (opensScreen(control) && !opensElsewhere) return;
  stop(event);
  hint();
}

export function keepViewOnly() {
  const listen = <Name extends keyof WindowEventMap>(
    name: Name,
    listener: (event: WindowEventMap[Name]) => void,
  ) => window.addEventListener(name, listener, {capture: true});

  for (const press of ['pointerdown', 'mousedown', 'pointerup', 'mouseup'] as const)
    listen(press, (event) => pressedToUse(event) && event.stopImmediatePropagation());
  listen('click', click);
  listen('auxclick', click);
  listen('keydown', pressKey);
  for (const change of ['beforeinput', 'submit'] as const) listen(change, stop);
  for (const drag of ['dragenter', 'dragover', 'drop'] as const)
    listen(drag, (event) => event.stopImmediatePropagation());
}
