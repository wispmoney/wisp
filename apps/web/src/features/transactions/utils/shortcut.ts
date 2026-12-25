export function isShortcut(event: KeyboardEvent) {
  if (event.defaultPrevented || event.repeat) return false;
  if (event.altKey || event.ctrlKey || event.metaKey) return false;
  const pressedIn = event.target;
  return !(pressedIn instanceof Element && pressedIn.closest('input, textarea, select'));
}
