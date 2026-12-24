import {
  type BankTransactionFilterParams,
  type BankTransactionSortParams,
  isAmountBound,
} from '@/features/banking/types/bank-transaction';
import {isExactAmount, toAmountBound} from '@/features/banking/utils/amount-filter';
import {FOUR_DIGIT_YEAR, hasFourDigitYear} from '@/utils/day-labels';

export type Sort = NonNullable<BankTransactionSortParams>;
export type Filters = BankTransactionFilterParams;

const DATES_SWAPPED = 'The start date is after the end date.';
export const DATES_ERRORS = [DATES_SWAPPED, FOUR_DIGIT_YEAR] as const;
const NOT_AN_AMOUNT = 'Enter an amount, such as 25 or 25.50.';
const AMOUNTS_SWAPPED = 'The lowest amount is above the highest.';
export const AMOUNT_ERRORS = [NOT_AN_AMOUNT, AMOUNTS_SWAPPED] as const;

export type DatesError = {field: 'from' | 'to'; text: string};

export function datesError(filters: Filters): DatesError | null {
  const {from, to} = filters.date ?? {};
  if (from && !hasFourDigitYear(from)) return {field: 'from', text: FOUR_DIGIT_YEAR};
  if (to && !hasFourDigitYear(to)) return {field: 'to', text: FOUR_DIGIT_YEAR};
  if (from && to && from > to) return {field: 'to', text: DATES_SWAPPED};
  return null;
}

export type AmountText = {exact: boolean; min: string; max: string};

const canBecomeAmount = (text: string) =>
  toAmountBound(text) !== null || isAmountBound(`0${text.trim().replace(',', '.')}0`);

export const amountTextOf = (filters: Filters): AmountText => {
  const {min = '', max = ''} = filters.amount ?? {};
  return {exact: isExactAmount(filters.amount ?? {}), min, max};
};

export type AmountRead = {
  amount?: Filters['amount'];
  error?: string;
  shown?: string;
  waitsForTyping?: boolean;
};

export function readAmountText(text: AmountText): AmountRead {
  const min = toAmountBound(text.min);
  const max = text.exact ? min : toAmountBound(text.max);
  if (min === null || max === null) {
    const halfTyped = canBecomeAmount(text.min) && (text.exact || canBecomeAmount(text.max));
    return {error: NOT_AN_AMOUNT, shown: halfTyped ? undefined : NOT_AN_AMOUNT};
  }
  if (min !== undefined && max !== undefined && Number(min) > Number(max)) {
    return {error: AMOUNTS_SWAPPED, shown: AMOUNTS_SWAPPED, waitsForTyping: true};
  }
  return {amount: min === undefined && max === undefined ? undefined : {min, max}};
}
