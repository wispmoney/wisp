import {X} from 'lucide-react';
import {type ReactNode, type Ref} from 'react';

import {Button} from '@/components/ui/button';
import {cn} from '@/utils/cn';

import {TextAction} from './text-action';

type SelectionSummary = {
  /** How many rows are picked: "3 selected", "All 576 selected". */
  label: string;
  /** What the picked rows add up to, or a limit they are over; left out when neither is known. */
  detail?: string | null;
  /** The next wider selection (every row shown, then every row that matches), while there is one. */
  selectMore?: {label: string; onSelect: () => void} | null;
};

/**
 * The actions for the rows picked in a list, docked under it in place of the list's footer. Where the list has a rail
 * (`lg` up) the dock also says what is picked and clears it; narrower, a `SelectionLine` at the top of the list does
 * that and the dock holds the actions alone, spread across the screen.
 */
export function SelectionDock({
  'aria-label': ariaLabel,
  summary,
  onClear,
  className,
  children,
  ...props
}: {
  'aria-label': string;
  summary: SelectionSummary;
  onClear: () => void;
  className?: string;
  children: ReactNode;
  ref?: Ref<HTMLDivElement>;
  'data-testid'?: string;
}) {
  return (
    <div
      role='toolbar'
      aria-label={ariaLabel}
      className={cn('flex min-h-11 items-center gap-1 border-t bg-background px-2 py-1', className)}
      {...props}
    >
      <div className='flex min-w-0 items-center gap-1 max-lg:hidden'>
        <Button variant='ghost' size='icon' aria-label='Clear the selection' onClick={onClear}>
          <X aria-hidden='true' />
        </Button>
        <SummaryText summary={summary} className='text-body-small' />
        {summary.selectMore && (
          <TextAction onClick={summary.selectMore.onSelect}>{summary.selectMore.label}</TextAction>
        )}
      </div>
      <div className='ml-auto flex min-w-0 items-center gap-1 max-lg:flex-1 max-lg:justify-around'>
        {children}
      </div>
    </div>
  );
}

/**
 * What is picked, on one line that takes the list header's place while rows are being picked on a screen too narrow
 * for the dock to say it: the count and total, the next wider selection and Done.
 */
export function SelectionLine({
  summary,
  onDone,
  className,
}: {
  summary: SelectionSummary;
  onDone: () => void;
  className?: string;
}) {
  return (
    <div
      className={cn(
        'flex h-12 min-w-0 items-center gap-1 bg-background px-(--page-inset) max-md:flex-1 md:border-b',
        className,
      )}
    >
      <SummaryText summary={summary} className='flex-1 text-body' />
      {summary.selectMore && (
        <TextAction onClick={summary.selectMore.onSelect}>{summary.selectMore.label}</TextAction>
      )}
      <Button variant='ghost' onClick={onDone} className='-mr-3 shrink-0'>
        Done
      </Button>
    </div>
  );
}

function SummaryText({summary, className}: {summary: SelectionSummary; className?: string}) {
  return (
    <p
      className={cn('min-w-0 truncate px-1 font-medium', className)}
      aria-live='polite'
      data-testid='selection-summary'
    >
      <span className='numeric'>{summary.label}</span>
      {summary.detail && (
        <span className='numeric font-normal text-muted-foreground'> · {summary.detail}</span>
      )}
    </p>
  );
}
