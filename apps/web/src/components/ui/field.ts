import {cva} from 'class-variance-authority';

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
