/* eslint-disable react-refresh/only-export-components -- shadcn/ui exports the variants next to the component */
import * as TogglePrimitive from '@radix-ui/react-toggle';
import {type VariantProps, cva} from 'class-variance-authority';
import * as React from 'react';

import {cn} from '@/utils/cn';

const toggleVariants = cva(
  'inline-flex items-center justify-center gap-2 rounded-md text-body-small font-medium transition-colors hover:bg-muted hover:text-foreground disabled:pointer-events-none disabled:opacity-50 data-[state=on]:bg-accent data-[state=on]:text-accent-foreground [&_svg]:pointer-events-none [&_svg]:size-4 [&_svg]:shrink-0 focus-visible:outline-2 focus-visible:outline-ring focus-visible:outline-offset-2',
  {
    variants: {
      variant: {
        default: 'bg-transparent',
        outline: 'border border-input bg-transparent hover:bg-accent hover:text-accent-foreground',
        segment:
          'touch-manipulation rounded-sm bg-transparent hover:bg-accent hover:text-accent-foreground active:bg-accent data-[state=on]:bg-secondary data-[state=on]:text-secondary-foreground',
      },
      size: {
        default: 'h-8 min-w-8 px-3',
        sm: 'h-7 min-w-7 px-2.5',
        segment:
          'h-7 min-w-7 px-2 max-sm:min-h-11 max-sm:min-w-11 pointer-coarse:min-h-11 pointer-coarse:min-w-11',
        // Fills its grid cell, so its focus outline sits inside.
        cell: 'h-7 min-w-0 px-2 focus-visible:-outline-offset-2 max-sm:min-h-11 pointer-coarse:min-h-11',
        segmentFit: 'h-7 min-w-0 px-1 whitespace-nowrap max-sm:min-h-11 pointer-coarse:min-h-11',
      },
    },
    defaultVariants: {
      variant: 'default',
      size: 'default',
    },
  },
);

const Toggle = React.forwardRef<
  React.ElementRef<typeof TogglePrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof TogglePrimitive.Root> & VariantProps<typeof toggleVariants>
>(({className, variant, size, ...props}, ref) => (
  <TogglePrimitive.Root
    ref={ref}
    className={cn(toggleVariants({variant, size, className}))}
    {...props}
  />
));

Toggle.displayName = TogglePrimitive.Root.displayName;

export {Toggle, toggleVariants};
