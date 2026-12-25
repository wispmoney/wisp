function scrollAreaViewport(element: Element) {
  const body = element.closest<HTMLElement>('[data-popup-body]');
  return body?.role === 'group'
    ? body
    : body?.querySelector<HTMLElement>(':scope > [role="group"]');
}

export function scrollEndIntoScrollArea(element: HTMLElement) {
  const viewport = scrollAreaViewport(element);
  if (!viewport) return;
  const [box, view] = [element.getBoundingClientRect(), viewport.getBoundingClientRect()];
  const endOutOfViewBy = Math.min(box.bottom - view.bottom, box.top - view.top);
  if (endOutOfViewBy > 0) viewport.scrollTop += endOutOfViewBy;
}

export function scrollToTopOfScrollArea(element: Element) {
  const viewport = scrollAreaViewport(element);
  if (viewport)
    viewport.scrollTop +=
      element.getBoundingClientRect().top - viewport.getBoundingClientRect().top;
}
