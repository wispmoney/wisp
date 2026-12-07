import type {BankTransactionFilterParams} from '../types/bank-transaction';

export type AmountRange = NonNullable<BankTransactionFilterParams['amount']>;

type Money = (value: number) => string;

/** A bound as money in the reporting currency, without cents when it has none; a bare number before one is known. */
export function formatAmountBound(value: number, currency: string | null | undefined) {
  const digits = Number.isInteger(value) ? {minimumFractionDigits: 0} : {};
  return currency
    ? new Intl.NumberFormat(undefined, {style: 'currency', currency, ...digits}).format(value)
    : new Intl.NumberFormat(undefined, {maximumFractionDigits: 2, ...digits}).format(value);
}

// Both ends of a range count, so the quick ranges stop a cent short of each other and no amount is in two.
export const AMOUNT_FILTER_PRESETS: readonly {
  id: string;
  range: AmountRange;
  label: (money: Money) => string;
}[] = [
  {id: 'under', range: {max: 9.99}, label: (money) => `Under ${money(10)}`},
  {id: 'between', range: {min: 10, max: 100}, label: (money) => `${money(10)} – ${money(100)}`},
  {id: 'over', range: {min: 100.01}, label: (money) => `Over ${money(100)}`},
];

export const amountPresetOf = ({min, max}: AmountRange) =>
  AMOUNT_FILTER_PRESETS.find(({range}) => range.min === min && range.max === max);

export function amountFilterLabel(range: AmountRange, currency: string | null | undefined) {
  const money: Money = (value) => formatAmountBound(value, currency);
  const preset = amountPresetOf(range);
  if (preset) return preset.label(money);
  const {min, max} = range;
  if (min !== undefined && max !== undefined) return `${money(min)} – ${money(max)}`;
  if (min !== undefined) return `At least ${money(min)}`;
  return max === undefined ? '' : `At most ${money(max)}`;
}
