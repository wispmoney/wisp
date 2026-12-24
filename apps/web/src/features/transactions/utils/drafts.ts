import {
  type BankTransactionFilterParams,
  type BankTransactionSortParams,
  isAmountBound,
} from '@/features/banking/types/bank-transaction';
import {isExactAmount, toAmountBound} from '@/features/banking/utils/amount-filter';
import {FOUR_DIGIT_YEAR, hasFourDigitYear} from '@/utils/day-labels';

export type Sort = NonNullable<BankTransactionSortParams>;
export type Filters = BankTransactionFilterParams;

export type DatesError = {field: 'from' | 'to'; text: string};

export function datesError(filters: Filters): DatesError | null {
  const {from, to} = filters.date ?? {};
  if (from && !hasFourDigitYear(from)) return {field: 'from', text: FOUR_DIGIT_YEAR};
  if (to && !hasFourDigitYear(to)) return {field: 'to', text: FOUR_DIGIT_YEAR};
  if (from && to && from > to)
    return {field: 'to', text: 'The start date is after the end date.'};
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
    const error = 'Enter an amount, such as 25 or 25.50.';
    const halfTyped = canBecomeAmount(text.min) && (text.exact || canBecomeAmount(text.max));
    return {error, shown: halfTyped ? undefined : error};
  }
  if (min !== undefined && max !== undefined && Number(min) > Number(max)) {
    const error = 'The lowest amount is above the highest.';
    return {error, shown: error, waitsForTyping: true};
  }
  return {amount: min === undefined && max === undefined ? undefined : {min, max}};
}
