import type {BankTransactionFilterItem} from '@/hooks/use-bank-transaction-filter-items';

import type {
  BankTransactionFilterParams,
  BankTransactionSortParams,
} from '../types/bank-transaction';
import {BankTransactionAccountFilter} from './bank-transaction-account-filter';
import {BankTransactionAmountFilter} from './bank-transaction-amount-filter';
import {BankTransactionCashFlowFilter} from './bank-transaction-cash-flow-filter';
import {BankTransactionCategoryFilter} from './bank-transaction-category-filter';
import {BankTransactionCategorySourceFilter} from './bank-transaction-category-source-filter';
import {BankTransactionDateFilter} from './bank-transaction-date-filter';
import {BankTransactionMerchantFilter} from './bank-transaction-merchant-filter';
import {BankTransactionSortPane} from './bank-transaction-sort-pane';
import {BankTransactionStatusFilter} from './bank-transaction-status-filter';
import {BankTransactionTagFilter} from './bank-transaction-tag-filter';

export type BankTransactionFilterPaneProps = {
  filters: BankTransactionFilterParams;
  sort: NonNullable<BankTransactionSortParams>;
  /** The page's `useLocalDate()` day. */
  today: string;
};

/** The panel that sets one menu filter, or the order. */
export function BankTransactionFilterPane({
  id,
  filters,
  sort,
  today,
}: BankTransactionFilterPaneProps & {id: BankTransactionFilterItem['key']}) {
  switch (id) {
    case 'date':
      return <BankTransactionDateFilter filters={filters} today={today} />;
    case 'amount':
      return <BankTransactionAmountFilter filters={filters} />;
    case 'categories':
      return <BankTransactionCategoryFilter filters={filters} />;
    case 'merchantGroup':
      return <BankTransactionMerchantFilter filters={filters} />;
    case 'tagIds':
      return <BankTransactionTagFilter filters={filters} />;
    case 'cashFlows':
      return <BankTransactionCashFlowFilter filters={filters} />;
    case 'bankAccountIds':
      return <BankTransactionAccountFilter filters={filters} />;
    case 'status':
      return <BankTransactionStatusFilter filters={filters} />;
    case 'categorySources':
      return <BankTransactionCategorySourceFilter filters={filters} />;
    case 'sort':
      return <BankTransactionSortPane sort={sort} />;
  }
}
