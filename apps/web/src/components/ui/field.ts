import {cva} from 'class-variance-authority';

/**
 * A field's box, for `Input` and the hand-built fields beside it (a text box that grows, a button that opens a
 * list). `outline` stands on a page or in a form; `muted` is borderless on grey, in a panel's row or a search box.
 */
export const fieldVariants = cva(
  'w-full rounded-md border px-3 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-sm:min-h-11 pointer-coarse:min-h-11',
  {
    variants: {
      variant: {
        outline: 'border-input bg-background',
        muted: 'border-transparent bg-muted',
      },
    },
    defaultVariants: {variant: 'outline'},
  },
);
