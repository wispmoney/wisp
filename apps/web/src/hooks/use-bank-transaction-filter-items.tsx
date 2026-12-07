import {useNavigate} from '@tanstack/react-router';
import type {ReactNode} from 'react';

import type {FilterMenuItem} from '@/components/shared/filter-menu';
import {useActiveBankAccounts} from '@/features/banking/api/use-active-bank-accounts';
import {BankTransactionAccountFilter} from '@/features/banking/components/bank-transaction-account-filter';
import {BankTransactionAmountFilter} from '@/features/banking/components/bank-transaction-amount-filter';
import {BankTransactionCashFlowFilter} from '@/features/banking/components/bank-transaction-cash-flow-filter';
import {BankTransactionCategoryFilter} from '@/features/banking/components/bank-transaction-category-filter';
import {BankTransactionCategorySourceFilter} from '@/features/banking/components/bank-transaction-category-source-filter';
import {BankTransactionDateFilter} from '@/features/banking/components/bank-transaction-date-filter';
import {BankTransactionMerchantFilter} from '@/features/banking/components/bank-transaction-merchant-filter';
import {BankTransactionSortPane} from '@/features/banking/components/bank-transaction-sort-pane';
import {BankTransactionStatusFilter} from '@/features/banking/components/bank-transaction-status-filter';
import {BankTransactionTagFilter} from '@/features/banking/components/bank-transaction-tag-filter';
import type {
  BankTransactionFilterParams,
  BankTransactionSearchParams,
  BankTransactionSortParams,
} from '@/features/banking/types/bank-transaction';
import {isDefaultSort, sortLabel} from '@/features/banking/utils/bank-transaction-sort';
import {isFilterSet} from '@/features/banking/utils/drill-filters';
import {
  SORT_ICON,
  TRANSACTION_FILTERS,
  type TransactionFilterId,
} from '@/features/banking/utils/transaction-filter-list';

import {useBankTransactionFilterLabels} from './use-bank-transaction-filter-labels';

const FILTER_IDS = Object.keys(TRANSACTION_FILTERS) as TransactionFilterId[];

/** Every filter and the order as a menu row with its panel, for the menu and for the chips that edit one. */
export function useBankTransactionFilterItems(
  filters: BankTransactionFilterParams,
  sort: NonNullable<BankTransactionSortParams>,
  today: string,
) {
  const navigate = useNavigate({from: '/transactions/'});
  const labels = useBankTransactionFilterLabels(filters, today);
  const {showsAccountFilter} = useActiveBankAccounts();
  const summary = (...keys: (keyof BankTransactionFilterParams)[]) =>
    labels.find((label) => keys.includes(label.key))?.label;
  const reset =
    (...keys: (keyof BankTransactionSearchParams)[]) =>
    () =>
      void navigate({
        search: (prev) => ({...prev, ...Object.fromEntries(keys.map((key) => [key, undefined]))}),
      });
  const panes: Record<TransactionFilterId, ReactNode> = {
    date: <BankTransactionDateFilter filters={filters} today={today} />,
    amount: <BankTransactionAmountFilter filters={filters} />,
    categories: <BankTransactionCategoryFilter filters={filters} />,
    merchantGroup: <BankTransactionMerchantFilter filters={filters} />,
    tagIds: <BankTransactionTagFilter filters={filters} />,
    cashFlows: <BankTransactionCashFlowFilter filters={filters} />,
    bankAccountIds: <BankTransactionAccountFilter filters={filters} />,
    status: <BankTransactionStatusFilter filters={filters} />,
    categorySources: <BankTransactionCategorySourceFilter filters={filters} />,
  };
  const item = (id: TransactionFilterId): FilterMenuItem => {
    const keys = id === 'status' ? (['needsAttention', 'waiting'] as const) : [id];
    return {
      key: id,
      ...TRANSACTION_FILTERS[id],
      summary: summary(...keys),
      isSet: keys.some((key) => isFilterSet(filters[key])),
      onReset: reset(...keys),
      pane: panes[id],
      wide: id === 'date',
    };
  };
  const sortItem: FilterMenuItem = {
    key: 'sort',
    label: sortLabel(sort),
    title: 'Sort by',
    icon: SORT_ICON,
    isSet: !isDefaultSort(sort),
    onReset: reset('sort'),
    pane: <BankTransactionSortPane sort={sort} />,
  };
  return {
    // With one known account there is nothing to choose, so its filter is left out.
    filterItems: FILTER_IDS.filter((id) => id !== 'bankAccountIds' || showsAccountFilter).map(item),
    item,
    sortItem,
    labels,
  };
}
