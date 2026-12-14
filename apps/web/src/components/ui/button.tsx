/* eslint-disable react-refresh/only-export-components -- shadcn/ui exports the variants next to the component */
import {Slot} from '@radix-ui/react-slot';
import {type VariantProps, cva} from 'class-variance-authority';
import * as React from 'react';

import {cn} from '@/utils/cn';

const buttonVariants = cva(
  'press-feedback inline-flex touch-manipulation items-center justify-center gap-2 whitespace-nowrap rounded-md text-body-small font-medium transition-colors disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2 max-sm:min-h-11 max-sm:min-w-11 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
  {
    variants: {
      variant: {
        default: 'bg-primary text-primary-foreground hover:bg-primary/90',
        destructive: 'bg-destructive text-destructive-foreground hover:bg-destructive/90',
        outline: 'border border-input bg-background hover:bg-accent hover:text-accent-foreground',
        secondary: 'bg-secondary text-secondary-foreground hover:bg-secondary/80',
        tonal: 'bg-tonal text-tonal-foreground hover:bg-tonal-hover',
        ghost: 'hover:bg-accent hover:text-accent-foreground',
        destructiveGhost: 'text-destructive hover:bg-destructive-muted hover:text-destructive',
        row: 'w-full rounded-none border-t text-muted-foreground hover:wash-hover',
        quiet:
          'font-normal text-muted-foreground hover:bg-accent hover:text-accent-foreground focus-visible:bg-accent',
        overlayClose:
          'bg-card font-normal text-muted-foreground hover:bg-accent hover:text-accent-foreground',
        link: 'underline-offset-4 hover:underline decoration-muted underline hover:decoration-foreground',
      },
      size: {
        default: 'h-8 px-3',
        sm: 'h-7 px-2.5',
        // Keeps a heading's line; on touch the target reaches past it.
        heading: 'justify-end -mr-1.5 h-5 px-1.5 max-sm:-my-3 pointer-coarse:-my-3',
        wrapping: 'h-auto min-h-7 px-2 text-left whitespace-normal',
        // A period as a title that opens the others, as wide as the longest month so what is beside it stays put.
        period: 'h-8 w-[11.5em] min-w-0 gap-1 px-1.5 text-body',
        // A word of a sentence: it keeps the line's height, and its target reaches past it.
        inline:
          'relative -mx-1 min-h-0! min-w-0! gap-0.5 rounded-sm px-1 font-normal text-foreground after:absolute after:-inset-x-1 after:-inset-y-3 data-[state=open]:bg-accent',
        icon: 'size-8',
        corner: 'size-9',
        // A phone bar's way back, its chevron as large as a sub-page's.
        back: 'size-11 focus-visible:-outline-offset-2 [&_svg]:size-6',
        cornerSheet: 'size-11',
        chip: 'h-8 min-w-0 gap-1.5 rounded-r-none pr-1.5 pl-2.5 font-normal',
        chipRemove: 'size-8 shrink-0 rounded-l-none sm:pointer-fine:w-6',
      },
    },
    compoundVariants: [{variant: 'row', class: 'h-11'}],
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

export interface ButtonProps
  extends React.ButtonHTMLAttributes<HTMLButtonElement>, VariantProps<typeof buttonVariants> {
  asChild?: boolean;
}

const Button = React.forwardRef<HTMLButtonElement, ButtonProps>(
  ({className, variant, size, asChild = false, ...props}, ref) => {
    const Comp = asChild ? Slot : 'button';
    return <Comp className={cn(buttonVariants({variant, size, className}))} ref={ref} {...props} />;
  },
);
Button.displayName = 'Button';

export {Button, buttonVariants};
