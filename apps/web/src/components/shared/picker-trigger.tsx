import {ChevronDown} from 'lucide-react';
import type {ComponentProps, MouseEvent} from 'react';

import {PendingLabel} from '@/components/shared/pending-label';
import {fieldVariants} from '@/components/ui/field';
import {cn} from '@/utils/cn';

/** A field that reads as a heading line's action: its size, no border or fill, over the rows its touch target reaches. */
export const FIELD_AS_TEXT =
  'relative z-10 h-7 w-fit gap-1.5 rounded-md border border-transparent bg-transparent px-2 text-body-small focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring hover:bg-accent max-sm:h-11 pointer-coarse:h-11';

/**
 * The field that opens a pick-one list in a properties panel. `busy` keeps it focusable while a choice saves, so
 * focus can come back to it when the list closes; it fades unless it reads "Saving…".
 */
export function PickerTrigger({
  busy,
  variant = 'muted',
  className,
  children,
  onClick,
  ...props
}: Omit<ComponentProps<'button'>, 'type' | 'role'> & {
  busy?: boolean;
  /** `outline` in a form of other fields; `text` at the end of a group's heading line, beside no other field. */
  variant?: 'muted' | 'outline' | 'quiet' | 'text';
}) {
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
        variant === 'text' ? FIELD_AS_TEXT : fieldVariants({variant}),
        'group flex min-w-0 items-center justify-between gap-2 text-left hover:bg-accent aria-disabled:cursor-not-allowed aria-disabled:not-has-data-saving:opacity-50',
        variant !== 'text' && 'h-8 text-body data-[state=open]:border-ring',
        variant === 'quiet' && 'data-[state=open]:bg-muted',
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

/** "Saving…" in a picker's place of its value while the choice saves, so nothing around the field moves. */
export function PickerSaving() {
  return (
    <span data-saving='' className='flex min-w-0 items-center text-muted-foreground'>
      <PendingLabel>Saving…</PendingLabel>
    </span>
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
