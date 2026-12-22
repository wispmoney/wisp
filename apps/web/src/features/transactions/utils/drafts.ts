import {
  type BankTransactionFilterParams,
  type BankTransactionSortParams,
  isAmountBound,
} from '@/features/banking/types/bank-transaction';
import {toAmountBound} from '@/features/banking/utils/amount-filter';

export type Sort = NonNullable<BankTransactionSortParams>;
export type Filters = BankTransactionFilterParams;

export function datesError(filters: Filters) {
  const {from, to} = filters.date ?? {};
  if (from && to && from > to) return 'The start date is after the end date.';
  return null;
}

export type AmountText = {exact: boolean; min: string; max: string};

const canBecomeAmount = (text: string) =>
  toAmountBound(text) !== null || isAmountBound(`0${text.trim().replace(',', '.')}0`);

export const amountTextOf = (filters: Filters): AmountText => {
  const {min, max} = filters.amount ?? {};
  return {
    exact: min !== undefined && min === max,
    min: min === undefined ? '' : String(min),
    max: max === undefined ? '' : String(max),
  };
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
  if (min !== undefined && max !== undefined && min > max) {
    const error = 'The lowest amount is above the highest.';
    return {error, shown: error, waitsForTyping: true};
  }
  return {amount: min === undefined && max === undefined ? undefined : {min, max}};
}
