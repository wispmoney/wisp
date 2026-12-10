import * as ProgressPrimitive from '@radix-ui/react-progress';
import {type VariantProps, cva} from 'class-variance-authority';
import * as React from 'react';

import {cn} from '@/utils/cn';

const progressVariants = cva('relative w-full overflow-hidden rounded-full', {
  variants: {
    size: {
      default: 'h-2 bg-secondary',
      sm: 'h-1.5 bg-muted',
      /** A hairline along the edge of a header: how far a walkthrough has come. */
      edge: 'h-0.5 rounded-none bg-border/60',
    },
  },
  defaultVariants: {size: 'default'},
});

const indicatorVariants = cva(
  'h-full w-full flex-1 transition-transform motion-reduce:transition-none',
  {
    variants: {
      tone: {default: 'bg-primary', chart: 'bg-chart-primary', chartIn: 'bg-chart-in'},
    },
    defaultVariants: {tone: 'default'},
  },
);

const Progress = React.forwardRef<
  React.ElementRef<typeof ProgressPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ProgressPrimitive.Root> &
    VariantProps<typeof progressVariants> &
    VariantProps<typeof indicatorVariants>
>(({className, size, tone, value, max = 100, ...props}, ref) => (
  <ProgressPrimitive.Root
    ref={ref}
    className={cn(progressVariants({size}), className)}
    value={value}
    max={max}
    {...props}
  >
    <ProgressPrimitive.Indicator
      className={indicatorVariants({tone})}
      style={{transform: `translateX(-${100 - ((value ?? 0) / max) * 100}%)`}}
    />
  </ProgressPrimitive.Root>
));
Progress.displayName = ProgressPrimitive.Root.displayName;

export {Progress};
