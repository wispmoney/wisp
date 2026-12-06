import * as ProgressPrimitive from '@radix-ui/react-progress';
import * as React from 'react';

import {cn} from '@/utils/cn';

const Progress = React.forwardRef<
  React.ElementRef<typeof ProgressPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof ProgressPrimitive.Root> & {indicatorClassName?: string}
>(({className, indicatorClassName, value, max = 100, ...props}, ref) => (
  <ProgressPrimitive.Root
    ref={ref}
    className={cn('relative h-2 w-full overflow-hidden rounded-full bg-secondary', className)}
    value={value}
    max={max}
    {...props}
  >
    <ProgressPrimitive.Indicator
      className={cn(
        'h-full w-full flex-1 bg-primary transition-transform motion-reduce:transition-none',
        indicatorClassName,
      )}
      style={{transform: `translateX(-${100 - ((value ?? 0) / max) * 100}%)`}}
    />
  </ProgressPrimitive.Root>
));
Progress.displayName = ProgressPrimitive.Root.displayName;

export {Progress};
