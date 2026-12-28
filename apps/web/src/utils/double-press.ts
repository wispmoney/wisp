import type {ForwardedRef} from 'react';

const SAME_SPOT = 20;
const DOUBLE_PRESS_MS = 500;

const everOpened = new WeakSet<Element>();
let hasOpenedSincePress = false;
let lastClick: {x: number; y: number; at: number} | undefined;
let isSuspect = false;
let isByMouse = false;
let ignoresPress: boolean | undefined;

export function guardsOpened(part: Element | null) {
  if (!part || everOpened.has(part)) return;
  everOpened.add(part);
  hasOpenedSincePress = true;
}

export const guardsOpenedWith =
  <Part extends Element>(ref: ForwardedRef<Part>) =>
  (part: Part | null) => {
    guardsOpened(part);
    if (typeof ref === 'function') return ref(part);
    if (ref) ref.current = part;
  };

export function guardsOpenedStep() {
  hasOpenedSincePress = true;
}

function followsAtSameSpot({timeStamp, clientX, clientY}: PointerEvent) {
  if (!lastClick || !hasOpenedSincePress) return false;
  return (
    timeStamp - lastClick.at < DOUBLE_PRESS_MS &&
    Math.hypot(clientX - lastClick.x, clientY - lastClick.y) < SAME_SPOT
  );
}

function startPress(press: PointerEvent) {
  isByMouse = press.pointerType === 'mouse';
  isSuspect = followsAtSameSpot(press);
  ignoresPress = undefined;
}

export function keepOpenForSecondPress(outsidePress: Event) {
  if (isSuspect) outsidePress.preventDefault();
}

function swallowSecond(event: MouseEvent) {
  if (ignoresPress === undefined) {
    ignoresPress = isSuspect && (!isByMouse || event.detail > 1);
    if (!ignoresPress) hasOpenedSincePress = false;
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
