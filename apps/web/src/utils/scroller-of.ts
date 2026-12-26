const scrolls = (element: HTMLElement) =>
  ['auto', 'scroll'].includes(getComputedStyle(element).overflowY);

export function scrollerOf(element: HTMLElement) {
  let nearest = element.parentElement;
  while (nearest && !scrolls(nearest)) nearest = nearest.parentElement;
  const popup = nearest?.closest<HTMLElement>('[data-popup-content]');
  return popup && scrolls(popup) ? popup : nearest;
}

export const listScrollerIn = (element: Element) =>
  element.querySelector<HTMLElement>('[data-fills-page] [role="group"]');
