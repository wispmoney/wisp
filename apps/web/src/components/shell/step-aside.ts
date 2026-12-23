const TYPING =
  ":is(input:not([type='checkbox'], [type='radio'], [type='range'], [type='button'], [type='submit'], [type='reset'], [type='file'], [type='color']), textarea, [contenteditable='true']):focus";

export function stepAsideWhileTyping(dock: HTMLElement) {
  const follow = () => {
    const isTyping = document.querySelector(TYPING) !== null;
    dock.toggleAttribute('data-typing', isTyping);
    if (isTyping) fieldLeaves.observe(document.body, {childList: true, subtree: true});
    else fieldLeaves.disconnect();
  };
  // WebKit: a focused field taken off the page fires no blur.
  const fieldLeaves = new MutationObserver(follow);
  follow();
  document.addEventListener('focusin', follow);
  document.addEventListener('focusout', follow);
  return () => {
    fieldLeaves.disconnect();
    document.removeEventListener('focusin', follow);
    document.removeEventListener('focusout', follow);
  };
}
