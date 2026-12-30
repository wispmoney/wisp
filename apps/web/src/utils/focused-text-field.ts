const FOCUSED_TEXT_FIELD =
  ":is(input:not([type='checkbox'], [type='radio'], [type='range'], [type='button'], [type='submit'], [type='reset'], [type='file'], [type='color']), textarea, [contenteditable='true']):focus";

export const focusedTextField = (within: ParentNode) =>
  within.querySelector<HTMLElement>(FOCUSED_TEXT_FIELD);
