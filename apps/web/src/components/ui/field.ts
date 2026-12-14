import {cva} from 'class-variance-authority';

/**
 * A field's box, for `Input` and the hand-built fields beside it (a text box that grows, a button that opens a
 * list). `outline` stands on a page or in a form; `muted` is borderless on grey, in a search box;
 * `quiet` shows its grey only under the pointer or with focus, in a panel's row.
 * `group` holds a field and its button side by side in one box.
 */
export const fieldVariants = cva(
  'w-full rounded-md border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring max-sm:min-h-11 pointer-coarse:min-h-11',
  {
    variants: {
      variant: {
        outline: 'border-input bg-background',
        muted: 'border-transparent bg-muted',
        quiet: 'border-transparent bg-transparent hover:bg-muted focus-visible:bg-muted',
      },
      layout: {
        text: 'px-3',
        group: 'flex h-11 max-sm:h-12',
      },
    },
    defaultVariants: {variant: 'outline', layout: 'text'},
  },
);
