/*
 * A single-choice list (time zone, reporting currency, transaction order, a category for several rows): rows 2px
 * apart, 36px with a mouse and 44px on phones and coarse pointers. Hover is the neutral `accent`; the saved choice,
 * marked `aria-current="true"` or `aria-checked="true"`, sits on the Midnight `selection` tint beside its check,
 * a shade deeper under the pointer.
 */
export const CHOICE_LIST = 'grid gap-0.5';

export const CHOICE_ROW =
  'min-h-9 w-full rounded-md px-2 py-1.5 text-left text-body hover:bg-accent focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-60 aria-checked:bg-selection aria-checked:hover:bg-selection-hover aria-[current=true]:bg-selection aria-[current=true]:hover:bg-selection-hover max-md:min-h-11 pointer-coarse:min-h-11';
