import {
  BANK_TRANSACTION_CATEGORY_FILTER_VALUES,
  BANK_TRANSACTION_UNCATEGORIZED,
  type BankTransactionBreakdownPart,
  type BankTransactionCategoryFilterValue,
} from '@wisp/contracts';
import {parse} from 'date-fns';

import type {BankTransactionSearchParams} from '@/features/banking/types/bank-transaction';

export type BankTransactionDrillSearch = Partial<BankTransactionSearchParams>;

/** A local-midnight date for a `YYYY-MM-DD` string, matching what the date filter produces. */
export function parseCalendarDate(value: string) {
  return parse(value, 'yyyy-MM-dd', new Date());
}

function dateRange(from: string, to: string) {
  return {from: parseCalendarDate(from), to: parseCalendarDate(to)};
}

export function periodDrill(from: string, to: string): BankTransactionDrillSearch {
  return {date: dateRange(from, to)};
}

/**
 * Exactly the rows behind a spending or income total between two dates: that cash flow, and, when the period
 * has rows still waiting for a base-currency amount, only rows that have one, since totals leave the rest out.
 */
export function flowDrill(
  flow: 'SPENDING' | 'INCOME',
  from: string,
  to: string,
  hasMissingBaseAmounts: boolean,
): BankTransactionDrillSearch {
  return {
    ...periodDrill(from, to),
    cashFlows: [flow],
    ...(hasMissingBaseAmounts ? {baseAmount: 'PRESENT' as const} : {}),
  };
}

/** A source without a merchant group has its display name as its key, which names the `incomeSource` chip. */
export function sourceDrill(
  source: Pick<BankTransactionBreakdownPart, 'key' | 'merchantGroupId'>,
  from: string,
  to: string,
  hasMissingBaseAmounts: boolean,
): BankTransactionDrillSearch {
  return {
    ...flowDrill('INCOME', from, to, hasMissingBaseAmounts),
    ...(source.merchantGroupId
      ? {merchantGroup: source.merchantGroupId}
      : {incomeSource: source.key}),
  };
}

function toCategoryFilterValue(key: string): BankTransactionCategoryFilterValue {
  return (BANK_TRANSACTION_CATEGORY_FILTER_VALUES as readonly string[]).includes(key)
    ? (key as BankTransactionCategoryFilterValue)
    : BANK_TRANSACTION_UNCATEGORIZED;
}

/**
 * The spending rows behind one or more breakdown keys between two dates. A stored category the list no longer has
 * opens the uncategorized rows, as its label reads Uncategorized.
 */
export function categoryDrill(
  keys: string | string[],
  from: string,
  to: string,
  hasMissingBaseAmounts: boolean,
): BankTransactionDrillSearch {
  return {
    ...flowDrill('SPENDING', from, to, hasMissingBaseAmounts),
    categories: [...new Set((Array.isArray(keys) ? keys : [keys]).map(toCategoryFilterValue))],
  };
}
