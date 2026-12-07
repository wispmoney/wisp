import type {FilterMenuItem} from '@/components/shared/filter-menu';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import type {
  BankTransactionFilterParams,
  BankTransactionSortParams,
} from '@/features/banking/types/bank-transaction';
import {isDefaultSort, sortLabel} from '@/features/banking/utils/bank-transaction-sort';
import {isFilterSet} from '@/features/banking/utils/drill-filters';
import {
  SORT_ICON,
  TRANSACTION_FILTERS,
  type TransactionFilterId,
  filterKeysOf,
} from '@/features/banking/utils/transaction-filter-list';

import {useBankTransactionFilterLabels} from './use-bank-transaction-filter-labels';
import {useClearBankTransactionSearch} from './use-clear-bank-transaction-search';

const FILTER_IDS = Object.keys(TRANSACTION_FILTERS) as TransactionFilterId[];

/** A menu filter, or the order, without its panel: what its menu row and its chip show. */
export type BankTransactionFilterItem = Omit<FilterMenuItem, 'key' | 'pane'> & {
  key: TransactionFilterId | 'sort';
};

export type BankTransactionFilterItems = ReturnType<typeof useBankTransactionFilterItems>;

export function useBankTransactionFilterItems(
  filters: BankTransactionFilterParams,
  sort: NonNullable<BankTransactionSortParams>,
  today: string,
) {
  const clear = useClearBankTransactionSearch();
  const labels = useBankTransactionFilterLabels(filters, today);
  const {showsAccountFilter} = useActiveBankAccounts();
  const summary = (...keys: (keyof BankTransactionFilterParams)[]) =>
    labels.find((label) => keys.includes(label.key))?.label;
  const item = (id: TransactionFilterId): BankTransactionFilterItem => {
    const keys = filterKeysOf(id);
    return {
      key: id,
      ...TRANSACTION_FILTERS[id],
      summary: summary(...keys),
      isSet: keys.some((key) => isFilterSet(filters[key])),
      onReset: () => clear(...keys),
      wide: id === 'date',
    };
  };
  const sortItem: BankTransactionFilterItem = {
    key: 'sort',
    label: sortLabel(sort),
    title: 'Sort by',
    icon: SORT_ICON,
    isSet: !isDefaultSort(sort),
    onReset: () => clear('sort'),
  };
  return {
    // With one known account there is nothing to choose, so its filter is left out.
    filterItems: FILTER_IDS.filter((id) => id !== 'bankAccountIds' || showsAccountFilter).map(item),
    item,
    sortItem,
    labels,
  };
}
