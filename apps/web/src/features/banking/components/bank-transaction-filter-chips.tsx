import {type FilterChip, FilterChips} from '@/components/shared/filter-chips';
import {useBankTransactionFilterItems} from '@/hooks/use-bank-transaction-filter-items';
import type {BankTransactionFilterKey} from '@/hooks/use-bank-transaction-filter-labels';
import {useClearBankTransactionSearch} from '@/hooks/use-clear-bank-transaction-search';

import {
  BANK_TRANSACTION_FILTER_KEYS,
  type BankTransactionFilterParams,
  type BankTransactionSortParams,
} from '../types/bank-transaction';
import {sortLabel} from '../utils/bank-transaction-sort';
import {
  LINK_FILTER_ICONS,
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

type LinkFilterKey = keyof typeof LINK_FILTER_ICONS;

/** The chips' places, one per filter, so a chip stays where it is while its value changes. */
const CHIP_ORDER: (TransactionFilterId | LinkFilterKey)[] = [
  'status',
  'date',
  'amount',
  'categories',
  'cashFlows',
  'bankAccountIds',
  'categorySources',
  'baseAmount',
  'categoryStatuses',
  'recurringSeriesKey',
  'merchantGroup',
  'incomeSource',
  'tagIds',
];

/** What a chip clears: every filter but the search, which has its own box, and the order. */
const CHIP_SEARCH_KEYS = [
  ...BANK_TRANSACTION_FILTER_KEYS.filter((key) => key !== 'search'),
  'sort',
] as const;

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
  const remove = useClearBankTransactionSearch();
  const {item, sortItem, labels} = useBankTransactionFilterItems(filters, sort, today);

  const chips: FilterChip[] = CHIP_ORDER.map((place) => {
    const set = labels.find(({key}) => (filterIdOf(key) ?? key) === place);
    if (place in LINK_FILTER_ICONS) {
      return {
        key: place,
        icon: LINK_FILTER_ICONS[place as LinkFilterKey],
        label: set?.label ?? '',
        full: set?.full,
        inForce: set !== undefined,
        onRemove: () => remove(place as LinkFilterKey),
      };
    }
    const id = place as TransactionFilterId;
    return {
      key: id,
      icon: TRANSACTION_FILTERS[id].icon,
      label: set?.label ?? TRANSACTION_FILTERS[id].label,
      full: set?.full,
      panel: item(id),
      inForce: set !== undefined,
      onRemove: () => set && remove(set.key),
    };
  });
  chips.push({
    key: 'sort',
    icon: SORT_ICON,
    label: sortLabel(sort),
    noun: 'order',
    panel: sortItem,
    inForce: sortItem.isSet,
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
