import type {
  BankTransactionFilterParams,
  BankTransactionSortParams,
} from '@/features/banking/types/bank-transaction';

export type Sort = NonNullable<BankTransactionSortParams>;
export type Filters = BankTransactionFilterParams;

export function datesError(filters: Filters) {
  const {from, to} = filters.date ?? {};
  if (from && to && from > to) return 'The start date is after the end date.';
  return null;
}

export type AmountText = {exact: boolean; min: string; max: string};

const AMOUNT = /^\d{1,12}([.,]\d{1,2})?$/;
const readAmount = (text: string) => {
  const typed = text.trim();
  if (!typed) return undefined;
  return AMOUNT.test(typed) ? Number(typed.replace(',', '.')) : null;
};

export const amountTextOf = (filters: Filters): AmountText => {
  const {min, max} = filters.amount ?? {};
  return {
    exact: min !== undefined && min === max,
    min: min === undefined ? '' : String(min),
    max: max === undefined ? '' : String(max),
  };
};

export function readAmountText(text: AmountText): {amount?: Filters['amount']; error?: string} {
  const min = readAmount(text.min);
  const max = text.exact ? min : readAmount(text.max);
  if (min === null || max === null) return {error: 'Enter an amount, such as 25 or 25.50.'};
  if (min !== undefined && max !== undefined && min > max)
    return {error: 'The lowest amount is above the highest.'};
  return {amount: min === undefined && max === undefined ? undefined : {min, max}};
}
