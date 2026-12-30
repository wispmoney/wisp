export const isShown = (element: Element) =>
  element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';

export const canTakeFocusBack = <E extends Element>(element: E | null | undefined): element is E =>
  !!element?.isConnected && isShown(element);

export function hasFocusMovedOn(insideClosing: Element | null) {
  const focused = document.querySelector(':focus');
  if (!focused) return false;
  const layer = focused.closest('[data-layer]');
  return !layer?.matches('[data-closed]') && !layer?.contains(insideClosing);
}
