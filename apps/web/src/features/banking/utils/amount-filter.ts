import {formatMoney, formatWholeMoney} from '@/features/dashboard/utils/money';

import {type BankTransactionFilterParams, isAmountBound} from '../types/bank-transaction';

export type AmountRange = NonNullable<BankTransactionFilterParams['amount']>;

type Money = (value: number) => string;

export function formatAmountBound(value: number, currency: string | null | undefined) {
  return Number.isInteger(value)
    ? formatWholeMoney(value, currency ?? null)
    : formatMoney(value, currency ?? null);
}

export function toAmountBound(text: string) {
  const typed = text.trim().replace(',', '.');
  if (!typed) return undefined;
  const number = typed.replace(/^\.(\d)/, '0.$1').replace(/^(\d+)\.$/, '$1');
  return isAmountBound(number) ? Number(number) : null;
}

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
  if (min !== undefined && min === max) return money(min);
  if (min !== undefined && max !== undefined) return `${money(min)} – ${money(max)}`;
  if (min !== undefined) return `At least ${money(min)}`;
  return max === undefined ? '' : `At most ${money(max)}`;
}
