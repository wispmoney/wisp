import {ChevronDown} from 'lucide-react';
import type {ComponentProps, MouseEvent} from 'react';

import {fieldVariants} from '@/components/ui/field';
import {cn} from '@/utils/cn';

/**
 * The field that opens a pick-one list in a properties panel. `busy` keeps it focusable while a choice saves, so
 * focus can come back to it when the list closes.
 */
export function PickerTrigger({
  busy,
  className,
  children,
  onClick,
  ...props
}: Omit<ComponentProps<'button'>, 'type' | 'role'> & {busy?: boolean}) {
  return (
    <button
      type='button'
      role='combobox'
      aria-disabled={busy || undefined}
      onClick={(event: MouseEvent<HTMLButtonElement>) => {
        if (busy) event.preventDefault();
        else onClick?.(event);
      }}
      className={cn(
        fieldVariants({variant: 'muted'}),
        'group flex h-8 min-w-0 items-center justify-between gap-2 text-left text-body hover:bg-accent aria-disabled:cursor-not-allowed aria-disabled:opacity-50 data-[state=open]:border-ring',
        className,
      )}
      {...props}
    >
      {children}
      <ChevronDown
        aria-hidden='true'
        className='size-4 shrink-0 opacity-50 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none'
      />
    </button>
  );
}
