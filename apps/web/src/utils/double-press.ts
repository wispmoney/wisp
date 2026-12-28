import type {ForwardedRef} from 'react';

const SAME_SPOT = 20;
const DOUBLE_PRESS_MS = {mouse: 500, touch: 300};

const everOpened = new WeakSet<Element>();
const openedSincePress = new Set<Element>();
let lastClick: {x: number; y: number; at: number} | undefined;
let isSuspect = false;
let isByMouse = false;
let ignoresPress: boolean | undefined;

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

function followsAtSameSpot({target, timeStamp, clientX, clientY}: PointerEvent) {
  if (!lastClick) return false;
  return (
    timeStamp - lastClick.at < DOUBLE_PRESS_MS[isByMouse ? 'mouse' : 'touch'] &&
    Math.hypot(clientX - lastClick.x, clientY - lastClick.y) < SAME_SPOT &&
    [...openedSincePress].some((part) => part.contains(target as Node))
  );
}

function startPress(press: PointerEvent) {
  isByMouse = press.pointerType === 'mouse';
  isSuspect = followsAtSameSpot(press);
  ignoresPress = undefined;
}

function swallowSecond(event: MouseEvent) {
  if (ignoresPress === undefined) {
    ignoresPress = isSuspect && (!isByMouse || event.detail > 1);
    if (!ignoresPress) openedSincePress.clear();
  }
  if (!ignoresPress) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}

function endPress(click: MouseEvent) {
  const isScripted = click.detail === 0;
  if (isScripted) return;
  swallowSecond(click);
  if (!ignoresPress) lastClick = {x: click.clientX, y: click.clientY, at: click.timeStamp};
}

export function ignoreDoublePresses() {
  window.addEventListener('pointerdown', startPress, true);
  window.addEventListener('mousedown', swallowSecond, true);
  window.addEventListener('click', endPress, true);
}
