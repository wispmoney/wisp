import * as CheckboxPrimitive from '@radix-ui/react-checkbox';
import {Check, Minus} from 'lucide-react';
import * as React from 'react';

import {cn} from '@/utils/cn';

const BOX =
  'h-4 w-4 shrink-0 rounded-full border border-primary data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground data-[state=indeterminate]:bg-primary data-[state=indeterminate]:text-primary-foreground';

function Tick({mixed}: {mixed: boolean}) {
  const Icon = mixed ? Minus : Check;
  return <Icon className='size-3' strokeWidth={3} />;
}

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
      'peer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring disabled:cursor-not-allowed disabled:opacity-50',
      BOX,
      className,
    )}
    {...props}
  >
    <CheckboxPrimitive.Indicator className='flex items-center justify-center text-current'>
      <Tick mixed={props.checked === 'indeterminate'} />
    </CheckboxPrimitive.Indicator>
  </CheckboxPrimitive.Root>
));
Checkbox.displayName = CheckboxPrimitive.Root.displayName;

/**
 * The checkbox's box drawn inside an option that is itself the control (a row of a searchable list), so it takes no
 * press or focus of its own. It is faint until its option is chosen.
 */
function CheckboxMark({
  checked,
  className,
}: {
  checked: boolean | 'indeterminate';
  className?: string;
}) {
  const on = checked === true ? 'checked' : 'unchecked';
  return (
    <span
      data-state={checked === 'indeterminate' ? checked : on}
      className={cn(
        'flex items-center justify-center data-[state=unchecked]:opacity-50',
        BOX,
        className,
      )}
    >
      {checked !== false && <Tick mixed={checked === 'indeterminate'} />}
    </span>
  );
}

export {Checkbox, CheckboxMark};
