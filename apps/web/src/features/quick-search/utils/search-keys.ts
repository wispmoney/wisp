const FIELD = 'input, textarea, select, [contenteditable="true"]';
const CLOSING = '[data-layer][data-closed]';
const OVER_PAGE = `:is([data-layer]:not([data-layer="panel"], [data-layer="tooltip"]), [role="dialog"], [role="alertdialog"], [role="menu"], [role="listbox"]):not([data-app-shell] *, ${CLOSING}, ${CLOSING} *)`;

export const isInClosingLayer = (target: EventTarget | null) =>
  target instanceof Element && target.closest(CLOSING) !== null;

const isApple = () => /Mac/.test(navigator.userAgent);

export const searchKeys = () => `/ ${isApple() ? 'Meta' : 'Control'}+K`;

export const searchChord = () => (isApple() ? '⌘K' : 'Ctrl+K');

const OTHER_ALPHABET = /^(?!\p{Script=Latin})\p{Letter}$/u;

const isKeyK = ({key, code}: KeyboardEvent) =>
  key.toLowerCase() === 'k' || (code === 'KeyK' && OTHER_ALPHABET.test(key));

export function isSearchChord(event: KeyboardEvent) {
  const {ctrlKey, metaKey, altKey, shiftKey, isComposing} = event;
  const [held, other] = isApple() ? [metaKey, ctrlKey] : [ctrlKey, metaKey];
  return isKeyK(event) && held && !other && !altKey && !shiftKey && !isComposing;
}

function isSlash({key, ctrlKey, metaKey, altKey, isComposing, target}: KeyboardEvent) {
  if (key !== '/' || ctrlKey || metaKey || altKey || isComposing) return false;
  return !(target instanceof Element && target.matches(FIELD) && !isInClosingLayer(target));
}

export function opensSearch(event: KeyboardEvent) {
  if (event.repeat || event.defaultPrevented) return false;
  if (!isSlash(event) && !isSearchChord(event)) return false;
  return document.querySelector(OVER_PAGE) === null;
}
