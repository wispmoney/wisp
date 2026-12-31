import {
  type BankTransactionCashFlowFilterValue,
  type BankTransactionCategoryStatusFilterValue,
} from '@wisp/contracts';

import {
  BANK_TRANSACTION_FILTER_KEYS,
  type BankTransactionFilterParams,
} from '../types/bank-transaction';

export const CASH_FLOW_LABELS: Record<BankTransactionCashFlowFilterValue, string> = {
  SPENDING: 'Spending',
  INCOME: 'Income',
  INTERNAL: 'Own transfers and exchanges',
  CURRENCY_EXCHANGE: 'Currency exchange',
  OWN_TRANSFER: 'Own transfer',
  LEFT_OUT: 'Left out of totals',
};

export const CATEGORY_STATUS_LABELS: Record<BankTransactionCategoryStatusFilterValue, string> = {
  FAILED: "Couldn't be categorized",
  CATEGORIZING: 'Categorizing',
};

export const isFilterSet = (value: unknown) => {
  if (Array.isArray(value)) return value.length > 0;
  if (value && typeof value === 'object')
    return Object.values(value).some((end) => end !== undefined);
  return Boolean(value);
};

export function countActiveFilters(filters: BankTransactionFilterParams) {
  return BANK_TRANSACTION_FILTER_KEYS.filter((key) => key !== 'search' && isFilterSet(filters[key]))
    .length;
}
