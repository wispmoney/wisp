const FIELD = 'input, textarea, select, [contenteditable="true"]';
const CLOSING = '[data-layer][data-closed]';
const OVER_PAGE = `:is([data-layer]:not([data-layer="panel"], [data-layer="tooltip"]), [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]):not([data-app-shell] *, ${CLOSING}, ${CLOSING} *)`;

export const isInClosingLayer = (target: EventTarget | null) =>
  target instanceof Element && target.closest(CLOSING) !== null;

export function opensWithSlash(event: KeyboardEvent) {
  const {key, repeat, ctrlKey, metaKey, altKey, defaultPrevented, target} = event;
  if (key !== '/' || repeat || ctrlKey || metaKey || altKey || defaultPrevented) return false;
  const isTyping = target instanceof Element && target.matches(FIELD) && !isInClosingLayer(target);
  return !isTyping && document.querySelector(OVER_PAGE) === null;
}
