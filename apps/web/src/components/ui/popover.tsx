import * as PopoverPrimitive from '@radix-ui/react-popover';
import * as React from 'react';

import {cn} from '@/utils/cn';

const Popover = PopoverPrimitive.Root;

const PopoverTrigger = PopoverPrimitive.Trigger;

const SURFACE = 'rounded-md border bg-popover text-popover-foreground shadow-md';

/** A popover's box on its own, for a `bare` `PopoverContent` that holds several side by side. */
const PopoverSurface = React.forwardRef<HTMLDivElement, React.ComponentPropsWithoutRef<'div'>>(
  ({className, ...props}, ref) => <div ref={ref} className={cn(SURFACE, className)} {...props} />,
);
PopoverSurface.displayName = 'PopoverSurface';

const CONTENT = {
  surface: cn(SURFACE, 'w-72 p-4'),
  fitted: cn(
    SURFACE,
    'w-auto max-w-(--radix-popover-content-available-width) overflow-hidden [&_[data-radix-scroll-area-viewport]>div]:block!',
  ),
  bare: 'w-auto',
};

const PopoverContent = React.forwardRef<
  React.ElementRef<typeof PopoverPrimitive.Content>,
  React.ComponentPropsWithoutRef<typeof PopoverPrimitive.Content> & {
    /**
     * `fitted` and `bare` are as wide as what they hold. `fitted` leaves the padding to its `ScrollArea`; `bare` draws no
     * box of its own, its `PopoverSurface`s do.
     */
    variant?: keyof typeof CONTENT;
  }
>(({className, align = 'center', sideOffset = 4, variant = 'surface', ...props}, ref) => (
  <PopoverPrimitive.Portal>
    <PopoverPrimitive.Content
      ref={ref}
      align={align}
      sideOffset={sideOffset}
      className={cn(
        CONTENT[variant],
        'overlay-motion z-50 max-h-(--radix-popover-content-available-height) max-w-[calc(100vw-(--spacing(8)))] origin-(--radix-popover-content-transform-origin) outline-hidden data-[side=bottom]:slide-in-from-top-2 data-[side=left]:slide-in-from-right-2 data-[side=right]:slide-in-from-left-2 data-[side=top]:slide-in-from-bottom-2 data-[state=closed]:animate-out data-[state=closed]:fade-out-0 data-[state=closed]:zoom-out-95 data-[state=open]:animate-in data-[state=open]:fade-in-0 data-[state=open]:zoom-in-95',
        className,
      )}
      {...props}
    />
  </PopoverPrimitive.Portal>
));
PopoverContent.displayName = PopoverPrimitive.Content.displayName;

export {Popover, PopoverTrigger, PopoverContent, PopoverSurface};
