import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import {Check, Minus} from 'lucide-react';
import * as React from 'react';

import {cn} from '@/utils/cn';

/**
 * A round box for a choice among several: a tick when checked, a dash when `checked` is `'indeterminate'` (some of
 * its group). A list where one option can be chosen shows a bare tick instead, so the circle never reads as a radio.
 */
const Checkbox = React.forwardRef<
  React.ElementRef<typeof CheckboxPrimitive.Root>,
  React.ComponentPropsWithoutRef<typeof CheckboxPrimitive.Root>
>(({className, ...props}, ref) => (
  <CheckboxPrimitive.Root
    ref={ref}
    className={cn(
      'peer h-4 w-4 shrink-0 rounded-full border border-primary focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground',
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className='flex items-center justify-center text-current'>
      {props.checked === 'indeterminate' ? (
        <Minus className='size-3' strokeWidth={3} />
      ) : (
        <Check className='size-3' strokeWidth={3} />
      )}
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

export {Checkbox};
