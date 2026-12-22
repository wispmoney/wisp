import {formatMoney, formatWholeMoney} from '@/features/dashboard/utils/money';

import {type BankTransactionFilterParams, isAmountBound} from '../types/bank-transaction';

export type AmountRange = NonNullable<BankTransactionFilterParams['amount']>;

type Money = (bound: string) => string;

export function formatAmountBound(bound: string, currency: string | null | undefined) {
  const value = Number(bound);
  return Number.isInteger(value)
    ? formatWholeMoney(value, currency ?? null)
    : formatMoney(value, currency ?? null);
}

export function toAmountBound(text: string) {
  const typed = text.trim().replace(',', '.');
  if (!typed) return undefined;
  const number = typed.replace(/^\.(\d)/, '0.$1').replace(/^(\d+)\.$/, '$1');
  return isAmountBound(number) ? String(Number(number)) : null;
}

export const AMOUNT_FILTER_PRESETS: readonly {
  id: string;
  range: AmountRange;
  label: (money: Money) => string;
}[] = [
  {id: 'under', range: {max: '9.99'}, label: (money) => `Under ${money('10')}`},
  {
    id: 'between',
    range: {min: '10', max: '100'},
    label: (money) => `${money('10')} – ${money('100')}`,
  },
  {id: 'over', range: {min: '100.01'}, label: (money) => `Over ${money('100')}`},
];

const sameBound = (a: string | undefined, b: string | undefined) =>
  a === undefined || b === undefined ? a === b : Number(a) === Number(b);

const sameAmountRange = (a: AmountRange, b: AmountRange) =>
  sameBound(a.min, b.min) && sameBound(a.max, b.max);

export const isExactAmount = ({min, max}: AmountRange) => min !== undefined && sameBound(min, max);

export const amountPresetOf = (range: AmountRange) =>
  AMOUNT_FILTER_PRESETS.find((preset) => sameAmountRange(preset.range, range));

export function amountFilterLabel(range: AmountRange, currency: string | null | undefined) {
  const money: Money = (bound) => formatAmountBound(bound, currency);
  const preset = amountPresetOf(range);
  if (preset) return preset.label(money);
  const {min, max} = range;
  if (min !== undefined && isExactAmount(range)) return money(min);
  if (min !== undefined && max !== undefined) return `${money(min)} – ${money(max)}`;
  if (min !== undefined) return `At least ${money(min)}`;
  return max === undefined ? '' : `At most ${money(max)}`;
}
