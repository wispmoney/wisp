import {useNavigate} from '@tanstack/react-router';
import {X} from 'lucide-react';

import {Button} from '@/components/ui/button';
import {ScrollArea, ScrollBar} from '@/components/ui/scroll-area';
import {
  type BankTransactionFilterKey,
  useBankTransactionFilterLabels,
} from '@/hooks/use-bank-transaction-filter-labels';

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
      className='shrink-0 font-normal text-muted-foreground'
      onClick={onClear}
    >
      Clear
    </Button>
  );
}

/**
 * Every filter in force as one removable chip, wherever it was set ("+ Add filter" or a link from Home). Unless
 * `wrap`, they keep one line that scrolls sideways: ten filters never push the rows off a phone's screen, and a list
 * that narrows never rewraps them and moves the rows under them. A chip cut short shows its whole label on hover.
 */
export function BankTransactionFilterChips({
  filters,
  today,
  onClear,
  wrap = false,
}: {
  filters: BankTransactionFilterParams;
  today: string;
  /** Clear at the end of the line, when the toolbar has no room for it. */
  onClear?: () => void;
  /** Wrapped onto as many lines as they need, where the list never narrows under them. */
  wrap?: boolean;
}) {
  const navigate = useNavigate({from: '/transactions/'});
  const chips = useChips(filters, today);
  if (chips.length === 0) return null;

  const remove = (key: BankTransactionFilterKey) =>
    void navigate({search: (prev) => ({...prev, [key]: undefined})});

  const list = (
    <ul
      aria-label='Filters in force'
      className={
        wrap
          ? 'flex flex-wrap items-center gap-2'
          : 'flex w-max items-center gap-2 px-1 pt-1 pr-8 pb-3'
      }
      data-testid='bank-transaction-filter-chips'
    >
      {chips.map(({key, label}) => (
        <li key={key} className='min-w-0 shrink-0'>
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
    <div className='flex min-w-0 items-center gap-2'>
      {wrap ? (
        <div className='min-w-0 flex-1'>{list}</div>
      ) : (
        // The padding keeps focus outlines whole and the overlay scrollbar off the chips; the fade marks the cut and
        // lifts while a chip has focus.
        <ScrollArea className='-mx-1 -mt-1 -mb-3 min-w-0 flex-1 mask-r-from-[calc(100%-2rem)] has-focus-visible:mask-none [&>[data-radix-scroll-area-viewport]]:overscroll-x-contain'>
          {list}
          <ScrollBar orientation='horizontal' />
        </ScrollArea>
      )}
      {onClear && <ClearFilters onClear={onClear} />}
    </div>
  );
}
