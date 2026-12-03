import {useNavigate} from '@tanstack/react-router';
import {X} from 'lucide-react';

import {Button} from '@/components/ui/button';
import {ScrollArea, ScrollBar} from '@/components/ui/scroll-area';
import {
  type BankTransactionFilterKey,
  useBankTransactionFilterLabels,
} from '@/hooks/use-bank-transaction-filter-labels';
import {cn} from '@/utils/cn';

import type {BankTransactionFilterParams} from '../types/bank-transaction';
import {BankTransactionAddFilter} from './bank-transaction-add-filter';

/** The filters in force as chips: To check is a tab and the search has its own box, so neither is one. */
function useChips(filters: BankTransactionFilterParams, today: string) {
  return useBankTransactionFilterLabels(filters, today).filter(
    (chip) => chip.key !== 'needsAttention',
  );
}

/**
 * "+ Add filter" and, with any filter in force and `onClear`, Clear. They sit in the toolbar; the chips get their own
 * row, so however many filters there are, the toolbar keeps its height.
 */
export function BankTransactionFilterActions({
  filters,
  today,
  onClear,
  compact = false,
}: {
  filters: BankTransactionFilterParams;
  /** The page's `useLocalDate()` day. */
  today: string;
  /** Where Clear sits here rather than after the chips. */
  onClear?: () => void;
  compact?: boolean | 'narrow';
}) {
  const hasChips = useChips(filters, today).length > 0;
  return (
    <div className='flex shrink-0 items-center gap-2'>
      <BankTransactionAddFilter filters={filters} today={today} compact={compact} />
      {hasChips && onClear && <ClearFilters onClear={onClear} />}
    </div>
  );
}

function ClearFilters({onClear}: {onClear: () => void}) {
  return (
    <Button
      variant='ghost'
      size='sm'
      className='h-10 shrink-0 font-normal text-muted-foreground sm:h-8'
      onClick={onClear}
    >
      Clear
    </Button>
  );
}

/**
 * Every filter in force as one removable chip, wherever it was set ("+ Add filter" or a link from Home). In a list
 * 28rem wide or more the chips wrap, unless `oneLine`; narrower, as on a phone, they stay on one line that scrolls
 * sideways, so ten filters never push the rows off the screen. A chip cut short shows its whole label on hover.
 */
export function BankTransactionFilterChips({
  filters,
  today,
  oneLine = false,
  onClear,
}: {
  filters: BankTransactionFilterParams;
  today: string;
  /** One line at any width, so a list that narrows never rewraps them and moves the rows under them. */
  oneLine?: boolean;
  /** Clear at the end of the line, when the toolbar has no room for it. */
  onClear?: () => void;
}) {
  const navigate = useNavigate({from: '/transactions/'});
  const chips = useChips(filters, today);
  if (chips.length === 0) return null;

  const remove = (key: BankTransactionFilterKey) =>
    void navigate({search: (prev) => ({...prev, [key]: undefined})});

  const list = (
    <ul
      aria-label='Filters in force'
      className={cn(
        'flex items-center gap-2',
        oneLine
          ? 'w-max p-1 pr-8'
          : 'min-w-0 flex-1 flex-wrap @max-md:-my-1 @max-md:-ml-1 @max-md:flex-nowrap @max-md:overflow-x-auto @max-md:overscroll-x-contain @max-md:mask-r-from-[calc(100%-2rem)] @max-md:py-1 @max-md:pr-8 @max-md:pl-1',
      )}
      data-testid='bank-transaction-filter-chips'
    >
      {chips.map(({key, label}) => (
        <li key={key} className={cn('min-w-0', oneLine ? 'shrink-0' : '@max-md:shrink-0')}>
          <Button
            variant='secondary'
            size='sm'
            className='h-10 max-w-72 gap-1.5 font-normal sm:h-8'
            aria-label={`Remove filter: ${label}`}
            title={label}
            onClick={() => remove(key)}
          >
            <span className='truncate'>{label}</span>
            <X aria-hidden='true' />
          </Button>
        </li>
      ))}
    </ul>
  );

  return (
    <div className='@container flex min-w-0 items-center gap-2'>
      {oneLine ? (
        // The padding inside keeps focus outlines whole; the fade marks the cut and lifts while a chip has focus.
        <ScrollArea className='-m-1 min-w-0 flex-1 mask-r-from-[calc(100%-2rem)] has-focus-visible:mask-none'>
          {list}
          <ScrollBar orientation='horizontal' />
        </ScrollArea>
      ) : (
        list
      )}
      {onClear && <ClearFilters onClear={onClear} />}
    </div>
  );
}
