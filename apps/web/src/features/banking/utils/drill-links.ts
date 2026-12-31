import {
  BANK_TRANSACTION_CATEGORY_FILTER_VALUES,
  BANK_TRANSACTION_UNCATEGORIZED,
  type BankTransactionBreakdownPart,
  type BankTransactionCategoryFilterValue,
} from '@wisp/contracts';

import type {BankTransactionSearchParams} from '../types/bank-transaction';

type BankTransactionDrillSearch = Omit<Partial<BankTransactionSearchParams>, 'bankAccountIds'>;

export function periodDrill(from: string, to: string): BankTransactionDrillSearch {
  return {date: {from, to}};
}

export function flowDrill(
  flow: 'SPENDING' | 'INCOME',
  from: string,
  to: string,
): BankTransactionDrillSearch {
  return {
    ...periodDrill(from, to),
    cashFlows: [flow],
  };
}

export function sourceDrill(
  source: Pick<BankTransactionBreakdownPart, 'key' | 'merchantGroupId'>,
  from: string,
  to: string,
): BankTransactionDrillSearch {
  return {
    ...flowDrill('INCOME', from, to),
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
): BankTransactionDrillSearch {
  return {
    ...flowDrill('SPENDING', from, to),
    categories: [...new Set((Array.isArray(keys) ? keys : [keys]).map(toCategoryFilterValue))],
  };
}
