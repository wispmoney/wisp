const TYPING =
  ":is(input:not([type='checkbox'], [type='radio'], [type='range'], [type='button'], [type='submit'], [type='reset'], [type='file'], [type='color']), textarea, [contenteditable='true']):focus";

export function marksTyping() {
  const mark = (isTyping: boolean) =>
    document.documentElement.toggleAttribute('data-typing', isTyping);
  const follow = () => {
    const isTyping = document.querySelector(TYPING) !== null;
    mark(isTyping);
    if (isTyping) fieldLeaves.observe(document.body, {childList: true, subtree: true});
    else fieldLeaves.disconnect();
  };
  // WebKit: a focused field taken off the page fires no blur.
  const fieldLeaves = new MutationObserver(follow);
  follow();
  document.addEventListener('focusin', follow, true);
  document.addEventListener('focusout', follow, true);
  return () => {
    mark(false);
    fieldLeaves.disconnect();
    document.removeEventListener('focusin', follow, true);
    document.removeEventListener('focusout', follow, true);
  };
}
