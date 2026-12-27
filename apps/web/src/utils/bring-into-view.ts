function isInView(element: HTMLElement) {
  const {left, top, bottom, width} = element.getBoundingClientRect();
  return [top + 1, bottom - 1].every((y) =>
    element.contains(document.elementFromPoint(left + width / 2, y)),
  );
}

export function bringIntoView(element: HTMLElement) {
  if (!isInView(element)) element.scrollIntoView({block: 'nearest'});
}
