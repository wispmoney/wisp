/*
 * A single-choice list (time zone, reporting currency, transaction order, a category for several rows): rows 2px
 * apart, 36px with a mouse and 44px on phones and coarse pointers. The saved choice, marked `aria-current="true"`
 * or `aria-checked="true"`, sits on `wash-selection` beside its check; so do a menu's open row (`aria-expanded`) and
 * a value switched on (`aria-pressed`).
 */
export const CHOICE_LIST = 'grid gap-0.5';

export const CHOICE_ROW =
  'min-h-9 w-full rounded-md px-2 py-1.5 text-left text-body hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-60 aria-checked:wash-selection aria-checked:hover:wash-selection-hover aria-expanded:wash-selection aria-expanded:hover:wash-selection-hover aria-pressed:wash-selection aria-pressed:hover:wash-selection-hover aria-[current=true]:wash-selection aria-[current=true]:hover:wash-selection-hover max-md:min-h-11 pointer-coarse:min-h-11';

/* A choice row that is an option of a bottom sheet on phones (a filter, an order): 48px there. */
export const SHEET_CHOICE_ROW = `${CHOICE_ROW} max-md:min-h-12`;
