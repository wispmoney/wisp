const FIELD = 'input, textarea, select, [contenteditable="true"]';
const OVER_PAGE =
  ':is([data-layer]:not([data-layer="panel"], [data-layer="tooltip"]), [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]):not([data-app-shell] *)';

export function opensWithSlash(event: KeyboardEvent) {
  const {key, repeat, ctrlKey, metaKey, altKey, defaultPrevented, target} = event;
  if (key !== '/' || repeat || ctrlKey || metaKey || altKey || defaultPrevented) return false;
  const isTyping = target instanceof Element && target.matches(FIELD);
  return !isTyping && document.querySelector(OVER_PAGE) === null;
}
