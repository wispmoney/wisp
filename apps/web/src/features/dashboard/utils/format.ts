import {BANK_TRANSACTION_UNCATEGORIZED_LABEL} from '@/features/banking/types/bank-transaction';
import {BANK_TRANSACTION_CATEGORY_META} from '@/features/banking/utils/bank-transaction-category-meta';

import {formatWholeMoney} from './money';

type CategoryKey = keyof typeof BANK_TRANSACTION_CATEGORY_META;

/** A stored category the list no longer has reads as Not categorized, like a row with no category. */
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

/**
 * The rem a character of a `text-body` figure takes, rounded up from about 0.46rem so there is some to spare. A table
 * whose figures can be semibold uses {@link BOLD_FIGURE_CHAR}.
 */
export const FIGURE_CHAR = 0.5;
export const BOLD_FIGURE_CHAR = 0.55;

export function figureColumnWidth(
  texts: string[],
  {perChar, padding, min = 0}: {perChar: number; padding: number; min?: number},
) {
  const longest = Math.max(0, ...texts.map((text) => text.length));
  return `${Math.max(min, Math.ceil((longest * perChar + padding) * 4) / 4)}rem`;
}

export function wholeCents(cents: number | null, currency: string | null) {
  return cents === null ? '—' : formatWholeMoney(cents / 100, currency);
}
