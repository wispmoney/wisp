const SAME_SPOT = 20;
const DOUBLE_PRESS_MS = 500;

let lastClick: {layer: Element | null; x: number; y: number; at: number} | undefined;
let ignoresPress = false;

const layerAt = ({target}: MouseEvent) =>
  target instanceof Element ? target.closest('[data-layer]') : null;

function isSecondOfDouble(press: MouseEvent) {
  if (!lastClick) return false;
  const layer = layerAt(press);
  return (
    layer !== null &&
    layer !== lastClick.layer &&
    press.timeStamp - lastClick.at < DOUBLE_PRESS_MS &&
    Math.hypot(press.clientX - lastClick.x, press.clientY - lastClick.y) < SAME_SPOT
  );
}

function startPress(press: PointerEvent) {
  ignoresPress = isSecondOfDouble(press);
}

function swallowIgnored(event: MouseEvent) {
  if (!ignoresPress) return;
  event.preventDefault();
  event.stopImmediatePropagation();
}

function endPress(click: MouseEvent) {
  const isScripted = click.detail === 0;
  if (isScripted) return;
  swallowIgnored(click);
  if (!ignoresPress)
    lastClick = {layer: layerAt(click), x: click.clientX, y: click.clientY, at: click.timeStamp};
}

export function keepDoublePressFromLayers() {
  window.addEventListener('pointerdown', startPress, true);
  window.addEventListener('mousedown', swallowIgnored, true);
  window.addEventListener('click', endPress, true);
}
