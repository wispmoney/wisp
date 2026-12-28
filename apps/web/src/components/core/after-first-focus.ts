export function afterFirstFocus(inside: HTMLElement, act: () => void) {
  const layer = inside.closest('[data-layer]')!;
  if (layer.matches(':focus-within')) {
    act();
    return undefined;
  }
  const onceFocused = () => queueMicrotask(act);
  layer.addEventListener('focusin', onceFocused, {once: true});
  return () => layer.removeEventListener('focusin', onceFocused);
}
