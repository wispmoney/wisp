import {isBankTransactionCategory} from '@wisp/contracts';

import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';

import type {MoneyFlowNode} from './money-flow';
import {OTHER_SLICE_COLOR} from './spending-slices';

export function nodeColor({kind, category}: MoneyFlowNode) {
  if (kind === 'source' || kind === 'other-income' || kind === 'refunds' || kind === 'left-over')
    return 'var(--color-chart-in)';
  return category && isBankTransactionCategory(category)
    ? BANK_TRANSACTION_CATEGORY_META[category].color
    : OTHER_SLICE_COLOR;
}

/** A source opens its transactions and a category its page; what stands for several or for the balance opens nothing. */
export const opens = ({source, category}: MoneyFlowNode) =>
  source !== undefined || category !== undefined;
