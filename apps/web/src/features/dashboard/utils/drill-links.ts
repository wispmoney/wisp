import {
  BANK_TRANSACTION_CATEGORY_FILTER_VALUES,
  BANK_TRANSACTION_UNCATEGORIZED,
  type BankTransactionBreakdownPart,
  type BankTransactionCategoryFilterValue,
} from '@wisp/contracts';
import {parse} from 'date-fns';

import type {BankTransactionSearchParams} from '@/features/banking/types/bank-transaction';

type BankTransactionDrillSearch = Partial<BankTransactionSearchParams>;

export function parseCalendarDate(value: string) {
  return parse(value, 'yyyy-MM-dd', new Date());
}

function dateRange(from: string, to: string) {
  return {from: parseCalendarDate(from), to: parseCalendarDate(to)};
}

export function periodDrill(from: string, to: string): BankTransactionDrillSearch {
  return {date: dateRange(from, to)};
}

function onlyRowsInTotals(hasMissingBaseAmounts: boolean): BankTransactionDrillSearch {
  return hasMissingBaseAmounts ? {baseAmount: 'PRESENT'} : {};
}

export function flowDrill(
  flow: 'SPENDING' | 'INCOME',
  from: string,
  to: string,
  hasMissingBaseAmounts: boolean,
): BankTransactionDrillSearch {
  return {
    ...periodDrill(from, to),
    cashFlows: [flow],
    ...onlyRowsInTotals(hasMissingBaseAmounts),
  };
}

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
