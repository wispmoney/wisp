import {useNavigate} from '@tanstack/react-router';

import {type FilterChip, FilterChips} from '@/components/shared/filter-chips';
import {useBankTransactionFilterItems} from '@/hooks/use-bank-transaction-filter-items';
import type {BankTransactionFilterKey} from '@/hooks/use-bank-transaction-filter-labels';

import {
  BANK_TRANSACTION_FILTER_KEYS,
  type BankTransactionFilterParams,
  type BankTransactionSortParams,
} from '../types/bank-transaction';
import {sortLabel} from '../utils/bank-transaction-sort';
import {
  SORT_ICON,
  TRANSACTION_FILTERS,
  type TransactionFilterId,
  showTransactionsLabel,
} from '../utils/transaction-filter-list';

/** The menu filter that sets each filter key; a key only a link sets (a total's rows, one recurring payment) has none. */
const filterIdOf = (key: BankTransactionFilterKey): TransactionFilterId | undefined => {
  if (key === 'needsAttention' || key === 'waiting') return 'status';
  return key in TRANSACTION_FILTERS ? (key as TransactionFilterId) : undefined;
};

/** What a chip clears: every filter but the search, which has its own box, and the order. */
const CHIP_SEARCH_KEYS = [
  ...BANK_TRANSACTION_FILTER_KEYS.filter((key) => key !== 'search'),
  'sort',
] as const;

/**
 * Every filter in force as a chip, wherever it was set (the menu or a link from another page), and the order when it
 * is not newest first.
 */
export function BankTransactionFilterChips({
  filters,
  sort,
  today,
  total,
  wrap = false,
}: {
  filters: BankTransactionFilterParams;
  sort: NonNullable<BankTransactionSortParams>;
  today: string;
  /** How many transactions match now, for the button that closes a chip's panel on a phone. */
  total: number | undefined;
  /** Wrapped onto as many lines as they need, where the list never narrows under them. */
  wrap?: boolean;
}) {
  const navigate = useNavigate({from: '/transactions/'});
  const {item, sortItem, labels} = useBankTransactionFilterItems(filters, sort, today);
  const remove = (...keys: readonly (BankTransactionFilterKey | 'sort')[]) =>
    void navigate({
      search: (prev) => ({...prev, ...Object.fromEntries(keys.map((key) => [key, undefined]))}),
    });

  const chips: FilterChip[] = labels.map(({key, label, full}) => {
    const id = filterIdOf(key);
    return {
      key,
      icon: id && TRANSACTION_FILTERS[id].icon,
      label,
      full,
      panel: id && item(id),
      onRemove: () => remove(key),
    };
  });
  if (sortItem.isSet)
    chips.push({
      key: 'sort',
      icon: SORT_ICON,
      label: sortLabel(sort),
      noun: 'order',
      panel: sortItem,
      onRemove: () => remove('sort'),
    });

  return (
    <FilterChips
      aria-label='Filters in force'
      chips={chips}
      onClear={() => remove(...CHIP_SEARCH_KEYS)}
      confirmLabel={showTransactionsLabel(total)}
      wrap={wrap}
      testId='bank-transaction-filter-chips'
      panelTestId='bank-transaction-filter-panel'
    />
  );
}
