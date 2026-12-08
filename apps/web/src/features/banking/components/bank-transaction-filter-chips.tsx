import {type FilterChip, FilterChips} from '@/components/shared/filter-chips';
import type {FilterMenuItem} from '@/components/shared/filter-menu';
import type {
  BankTransactionFilterItem,
  BankTransactionFilterItems,
} from '@/hooks/use-bank-transaction-filter-items';
import {useClearBankTransactionSearch} from '@/hooks/use-clear-bank-transaction-search';

import {BANK_TRANSACTION_FILTER_KEYS} from '../types/bank-transaction';
import {
  LINK_FILTER_ICONS,
  SORT_ICON,
  TRANSACTION_FILTERS,
  type TransactionFilterId,
  filterIdOf,
  showTransactionsLabel,
} from '../utils/transaction-filter-list';
import {
  BankTransactionFilterPane,
  type BankTransactionFilterPaneProps,
} from './bank-transaction-filter-pane';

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
  items: {item, sortItem, labels},
  total,
  wrap = false,
  ...pane
}: BankTransactionFilterPaneProps & {
  /** The page's `useBankTransactionFilterItems()`, which the menu shares. */
  items: BankTransactionFilterItems;
  /** How many transactions match now, for the button that closes a chip's panel on a phone. */
  total: number | undefined;
  /** Wrapped onto as many lines as they need, where the list never narrows under them. */
  wrap?: boolean;
}) {
  const remove = useClearBankTransactionSearch();
  const withPane = (entry: BankTransactionFilterItem): FilterMenuItem => ({
    ...entry,
    pane: <BankTransactionFilterPane id={entry.key} {...pane} />,
  });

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
      panel: withPane(item(id)),
      inForce: set !== undefined,
      onRemove: () => set && remove(set.key),
    };
  });
  chips.push({
    key: 'sort',
    icon: SORT_ICON,
    label: sortItem.label,
    noun: 'order',
    panel: withPane(sortItem),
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
