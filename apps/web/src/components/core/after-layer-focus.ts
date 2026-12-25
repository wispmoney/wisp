export function afterLayerFocus(inside: HTMLElement, run: () => void) {
  const layer = inside.closest('[data-layer]');
  if (!layer) return;
  if (layer.matches(':focus-within')) {
    run();
    return;
  }
  const afterFirstFocus = () => queueMicrotask(run);
  layer.addEventListener('focusin', afterFirstFocus, {once: true});
  return () => layer.removeEventListener('focusin', afterFirstFocus);
}
