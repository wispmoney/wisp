import {useState} from 'react';

import {FilterMenu} from '@/components/shared/filter-menu';
import {useBankTransactionFilterItems} from '@/hooks/use-bank-transaction-filter-items';
import {useBankTransactionFilterMatches} from '@/hooks/use-bank-transaction-filter-matches';

import type {
  BankTransactionFilterParams,
  BankTransactionSortParams,
} from '../types/bank-transaction';
import {showTransactionsLabel} from '../utils/transaction-filter-list';

/** Transactions' one menu for its filters and its order. */
export function BankTransactionFilterMenu({
  filters,
  sort,
  today,
  total,
}: {
  filters: BankTransactionFilterParams;
  sort: NonNullable<BankTransactionSortParams>;
  /** The page's `useLocalDate()` day. */
  today: string;
  /** How many transactions match now; left out until the list has answered. */
  total: number | undefined;
}) {
  const {filterItems, sortItem, labels} = useBankTransactionFilterItems(filters, sort, today);
  const [query, setQuery] = useState('');
  const matches = useBankTransactionFilterMatches(filters, query);

  return (
    <FilterMenu
      label='Filter and sort'
      count={labels.length + (sortItem.isSet ? 1 : 0)}
      groups={[
        {title: 'Filter by', items: filterItems},
        {title: 'Sort by', items: [sortItem]},
      ]}
      search={{query, onQueryChange: setQuery, matches}}
      confirmLabel={showTransactionsLabel(total)}
      onOpenChange={(open) => {
        if (!open) setQuery('');
      }}
      testId='bank-transaction-filters'
    />
  );
}
