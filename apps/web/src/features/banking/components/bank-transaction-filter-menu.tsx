import {useState} from 'react';

import {FilterMenu, type FilterMenuItem} from '@/components/shared/filter-menu';
import type {
  BankTransactionFilterItem,
  BankTransactionFilterItems,
} from '@/hooks/use-bank-transaction-filter-items';
import {
  type BankTransactionFilterMatch,
  useBankTransactionFilterMatches,
} from '@/hooks/use-bank-transaction-filter-matches';

import {TRANSACTION_FILTERS, showTransactionsLabel} from '../utils/transaction-filter-list';
import {BankTransactionCategoryIcon} from './bank-transaction-category-icon';
import {
  BankTransactionFilterPane,
  type BankTransactionFilterPaneProps,
} from './bank-transaction-filter-pane';
import {TagDot} from './tag-pill';

function MatchLead({filter, mark}: Pick<BankTransactionFilterMatch, 'filter' | 'mark'>) {
  if (mark && 'category' in mark)
    return <BankTransactionCategoryIcon category={mark.category} className='size-4' />;
  if (mark)
    return (
      <span className='inline-grid size-4 shrink-0 place-items-center'>
        <TagDot color={mark.tagColor} />
      </span>
    );
  const Icon = TRANSACTION_FILTERS[filter].icon;
  return <Icon aria-hidden='true' className='size-4 shrink-0 text-muted-foreground' />;
}

export function BankTransactionFilterMenu({
  items: {filterItems, sortItem},
  total,
  ...pane
}: BankTransactionFilterPaneProps & {
  /** The page's `useBankTransactionFilterItems()`, which the chips share. */
  items: BankTransactionFilterItems;
  /** How many transactions match now; left out until the list has answered. */
  total: number | undefined;
}) {
  const [query, setQuery] = useState('');
  const found = useBankTransactionFilterMatches(pane.filters, query, pane.today);
  const withPane = (item: BankTransactionFilterItem): FilterMenuItem => ({
    ...item,
    pane: <BankTransactionFilterPane id={item.key} {...pane} />,
  });
  const matches = found.matches.map(({filter, mark, ...match}) => ({
    ...match,
    filter: TRANSACTION_FILTERS[filter].label,
    lead: <MatchLead filter={filter} mark={mark} />,
  }));

  return (
    <FilterMenu
      label='Filter and sort'
      count={[...filterItems, sortItem].filter(({isSet}) => isSet).length}
      groups={[
        {title: 'Filter by', items: filterItems.map(withPane)},
        {title: 'Sort by', items: [withPane(sortItem)]},
      ]}
      search={{query, onQueryChange: setQuery, matches, isSearching: found.isSearching}}
      confirmLabel={showTransactionsLabel(total)}
      onOpenChange={(open) => {
        if (!open) setQuery('');
      }}
      testId='bank-transaction-filters'
    />
  );
}
