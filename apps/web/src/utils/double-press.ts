import type {ForwardedRef} from 'react';

const SAME_SPOT = 20;
const DOUBLE_PRESS_MS = 500;

const everOpened = new WeakSet<Element>();
const openedSincePress = new Set<Element>();
let lastClick: {x: number; y: number; at: number} | undefined;
let ignoresPress = false;

export function guardsOpened(part: Element | null) {
  if (!part || everOpened.has(part)) return;
  everOpened.add(part);
  openedSincePress.add(part);
}

export const guardsOpenedWith =
  <Part extends Element>(ref: ForwardedRef<Part>) =>
  (part: Part | null) => {
    guardsOpened(part);
    if (typeof ref === 'function') return ref(part);
    if (ref) ref.current = part;
  };

export const guardsWholePage = () => void openedSincePress.add(document.documentElement);

function isSecondOfDouble({target, timeStamp, clientX, clientY}: PointerEvent) {
  if (!lastClick) return false;
  return (
    timeStamp - lastClick.at < DOUBLE_PRESS_MS &&
    Math.hypot(clientX - lastClick.x, clientY - lastClick.y) < SAME_SPOT &&
    [...openedSincePress].some((part) => part.contains(target as Node))
  );
}

function swallowIgnored(event: MouseEvent) {
  if (!ignoresPress) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}

function startPress(press: PointerEvent) {
  ignoresPress = isSecondOfDouble(press);
  if (!ignoresPress) openedSincePress.clear();
}

function endPress(click: MouseEvent) {
  const isScripted = click.detail === 0;
  if (isScripted) return;
  swallowIgnored(click);
  if (!ignoresPress) lastClick = {x: click.clientX, y: click.clientY, at: click.timeStamp};
}

export function ignoreDoublePresses() {
  window.addEventListener('pointerdown', startPress, true);
  window.addEventListener('mousedown', swallowIgnored, true);
  window.addEventListener('click', endPress, true);
}
