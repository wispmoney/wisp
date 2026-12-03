/*
 * A single-choice list (time zone, reporting currency, transaction order, a category for several rows): rows 2px
 * apart, 36px with a mouse and 44px on phones and coarse pointers. The saved choice, marked `aria-current="true"`
 * or `aria-checked="true"`, sits on `wash-selection` with the Midnight edge beside its check.
 */
export const CHOICE_LIST = 'grid gap-0.5';

export const CHOICE_ROW =
  'min-h-9 w-full rounded-md px-2 py-1.5 text-left text-body hover:wash-hover focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-ring disabled:pointer-events-none disabled:opacity-60 aria-checked:wash-selection aria-checked:selected-edge aria-checked:hover:wash-selection-hover aria-[current=true]:wash-selection aria-[current=true]:selected-edge aria-[current=true]:hover:wash-selection-hover max-md:min-h-11 pointer-coarse:min-h-11';
