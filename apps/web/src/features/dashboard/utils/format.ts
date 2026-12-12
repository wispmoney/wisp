import {BANK_TRANSACTION_UNCATEGORIZED_LABEL} from '@/features/banking/types/bank-transaction';
import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';

import {formatWholeMoney} from './money';

type CategoryKey = keyof typeof BANK_TRANSACTION_CATEGORY_META;

/** A stored category the list no longer has reads as Uncategorized, like a row with no category. */
export function categoryLabel(key: string) {
  return (
    BANK_TRANSACTION_CATEGORY_META[key as CategoryKey]?.label ??
    BANK_TRANSACTION_UNCATEGORIZED_LABEL
  );
}

export function signOf(value: number) {
  if (value > 0) return '+';
  if (value < 0) return '−';
  return '';
}

export function signed(cents: number, currency: string | null) {
  const sign = signOf(cents);
  return `${sign}${formatWholeMoney(Math.abs(cents) / 100, currency)}`;
}

export function signedPct(ratio: number) {
  const value = Math.round(ratio * 100);
  return `${signOf(value)}${Math.abs(value)}%`;
}

export function pct(ratio: number) {
  const value = Math.round(ratio * 100);
  return `${value < 0 ? '−' : ''}${Math.abs(value)}%`;
}

export function wholeCents(cents: number | null, currency: string | null) {
  return cents === null ? '—' : formatWholeMoney(cents / 100, currency);
}
