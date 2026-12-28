export function afterFirstFocus(inside: HTMLElement, act: () => void) {
  const layer = inside.closest<HTMLElement>('[data-layer]')!;
  if (layer.matches(':focus-within')) {
    act();
    return undefined;
  }
  const startsOnItself = layer.dataset.layer === 'menu';
  const onFocus = ({target}: FocusEvent) => {
    if (target === layer && !startsOnItself) return;
    layer.removeEventListener('focusin', onFocus);
    queueMicrotask(act);
  };
  layer.addEventListener('focusin', onFocus);
  return () => layer.removeEventListener('focusin', onFocus);
}
