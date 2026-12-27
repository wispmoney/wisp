export const isShown = (element: Element) =>
  element.getClientRects().length > 0 && getComputedStyle(element).visibility === 'visible';

export const canTakeFocusBack = <E extends Element>(element: E | null | undefined): element is E =>
  !!element?.isConnected && isShown(element);
