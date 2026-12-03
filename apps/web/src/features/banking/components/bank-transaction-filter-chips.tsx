import {useNavigate} from '@tanstack/react-router';
import {X} from 'lucide-react';

import {Button} from '@/components/ui/button';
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
 * "+ Add filter" and, with any filter in force, Clear. They sit in the toolbar; the chips get their own row, so however
 * many filters there are, the toolbar keeps its height.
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
  onClear: () => void;
  compact?: boolean | 'narrow';
}) {
  const hasChips = useChips(filters, today).length > 0;
  return (
    <div className='flex shrink-0 items-center gap-2'>
      <BankTransactionAddFilter filters={filters} today={today} compact={compact} />
      {hasChips && (
        <Button
          variant='ghost'
          size='sm'
          className='h-10 font-normal text-muted-foreground sm:h-8'
          onClick={onClear}
        >
          Clear
        </Button>
      )}
    </div>
  );
}

/**
 * Every filter in force as one removable chip, wherever it was set ("+ Add filter" or a link from Home). In a list
 * 28rem wide or more the chips wrap; narrower, as on a phone, they stay on one line that scrolls sideways, so ten
 * filters never push the rows off the screen. A chip cut short shows its whole label on hover.
 */
export function BankTransactionFilterChips({
  filters,
  today,
}: {
  filters: BankTransactionFilterParams;
  today: string;
}) {
  const navigate = useNavigate({from: '/transactions/'});
  const chips = useChips(filters, today);
  if (chips.length === 0) return null;

  const remove = (key: BankTransactionFilterKey) =>
    void navigate({search: (prev) => ({...prev, [key]: undefined})});

  return (
    <div className='@container min-w-0'>
      <ul
        aria-label='Filters in force'
        className='flex flex-wrap items-center gap-2 @max-md:flex-nowrap @max-md:overflow-x-auto @max-md:overscroll-x-contain @max-md:mask-r-from-[calc(100%-2rem)] @max-md:pr-8'
        data-testid='bank-transaction-filter-chips'
      >
        {chips.map(({key, label}) => (
          <li key={key} className='min-w-0 @max-md:shrink-0'>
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
    </div>
  );
}
