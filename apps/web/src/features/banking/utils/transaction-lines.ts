import type {BankTransaction} from '@wisp/contracts';

import {dotted} from '@/utils/dotted';
import {signedAmount} from '@/utils/format-currency';

import {
  formatBankTransactionActivity,
  formatBankTransactionCategory,
  isUncategorized,
} from './formatters';

export type SecondAmount =
  {state: 'known'; label: string; text: string} | {state: 'waiting'; text: string};
export type MainCurrency =
  'loading' | {currency: string | null; recalculating: boolean} | undefined;

export function secondAmount(
  {
    amount,
    currency,
    amountInBaseCurrency,
    instructedAmount,
    instructedCurrency,
  }: Pick<
    BankTransaction,
    'amount' | 'currency' | 'amountInBaseCurrency' | 'instructedAmount' | 'instructedCurrency'
  >,
  main: MainCurrency,
): SecondAmount | undefined {
  const original =
    instructedAmount && instructedCurrency && instructedCurrency !== currency
      ? signedAmount(
          Math.sign(Number(amount)) * Math.abs(Number(instructedAmount)),
          instructedCurrency,
        )
      : null;
  if (main === 'loading') {
    if (amountInBaseCurrency === null) return undefined;
    if (Number(amountInBaseCurrency) !== Number(amount))
      return {state: 'waiting', text: signedAmount(Number(amountInBaseCurrency), currency)};
    return original ? {state: 'waiting', text: original} : undefined;
  }
  if (!main?.currency) return undefined;
  if (currency === main.currency)
    return original ? {state: 'known', label: 'Original amount', text: original} : undefined;
  if (main.recalculating || amountInBaseCurrency === null) return undefined;
  return {
    state: 'known',
    label: 'In your main currency',
    text: signedAmount(Number(amountInBaseCurrency), main.currency),
  };
}

export function categoryOf(transaction: BankTransaction) {
  const activity = formatBankTransactionActivity(transaction);
  if (activity) return {label: activity, kind: 'activity' as const};
  if (isUncategorized(transaction)) return {label: 'Uncategorized', kind: 'uncategorized' as const};
  if (transaction.categoryWaitingUntil !== null)
    return {
      label: transaction.category
        ? dotted([formatBankTransactionCategory(transaction.category), 'Waiting'])
        : 'Waiting',
      kind: 'waiting' as const,
    };
  if (!transaction.category && ['PENDING', 'PROCESSING'].includes(transaction.categoryStatus))
    return {label: 'Categorizing…', kind: 'waiting' as const};
  return {
    label: formatBankTransactionCategory(transaction.category),
    kind: 'category' as const,
  };
}
