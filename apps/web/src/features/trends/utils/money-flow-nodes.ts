import {isBankTransactionCategory} from '@wisp/contracts';

import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';

import type {MoneyFlowNode} from './money-flow';

export const NEUTRAL_COLOR = 'color-mix(in oklab, var(--color-chart-primary) 85%, transparent)';
export const OTHER_COLOR = 'color-mix(in oklab, var(--color-chart-primary) 72%, transparent)';

export function nodeColor({kind, category}: MoneyFlowNode) {
  if (kind === 'source' || kind === 'other-income' || kind === 'refunds' || kind === 'left-over')
    return 'var(--color-chart-in)';
  return category && isBankTransactionCategory(category)
    ? BANK_TRANSACTION_CATEGORY_META[category].color
    : OTHER_COLOR;
}

export const opens = ({source, category}: MoneyFlowNode) =>
  source !== undefined || category !== undefined;
