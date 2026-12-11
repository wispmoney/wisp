import {ChevronDown} from 'lucide-react';
import type {ComponentProps, MouseEvent} from 'react';

import {PendingLabel} from '@/components/shared/pending-label';
import {fieldVariants} from '@/components/ui/field';
import {cn} from '@/utils/cn';

/**
 * The field that opens a pick-one list in a properties panel. While a choice saves (`busy`) it reads "Saving…" in place
 * of its value, so nothing around it moves; `SavingAnnouncement` beside it tells screen readers. It stays focusable, so focus can come back to it when the list closes.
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
        'group flex h-8 min-w-0 items-center justify-between gap-2 text-left text-body hover:bg-accent aria-disabled:cursor-not-allowed data-[state=open]:border-ring',
        className,
      )}
      {...props}
    >
      {busy ? (
        <span className='flex min-w-0 items-center text-muted-foreground'>
          <PendingLabel>Saving…</PendingLabel>
        </span>
      ) : (
        children
      )}
      <ChevronDown
        aria-hidden='true'
        className='size-4 shrink-0 opacity-50 transition-transform group-data-[state=open]:rotate-180 motion-reduce:transition-none'
      />
    </button>
  );
}

/** Says "Saving…" to screen readers while a picker's choice saves; the field itself shows it on screen. */
export function SavingAnnouncement({saving}: {saving: boolean}) {
  return (
    <span role='status' aria-live='polite' className='sr-only'>
      {saving ? 'Saving…' : ''}
    </span>
  );
}
