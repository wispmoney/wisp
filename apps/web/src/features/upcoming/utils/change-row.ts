import type {RecurringChange} from '@wisp/contracts';

import {formatAmount, riseTone} from '@/features/banking/utils/recurring-format';
import {centsMoney, toCents} from '@/utils/money';

import type {Hint} from './price-hint';
import {shortDay} from './words';

const TONES = {warning: 'attention', success: 'positive'} as const;

export function changeRow(
  change: RecurringChange,
  today: string,
): {detail: string; amount: string; hint: Hint | null} {
  const {series, amount} = change;
  if (change.kind === 'NEW_SERIES')
    return {
      detail: `New · first paid ${shortDay(change.firstDate, today)}`,
      amount: formatAmount({...series, typicalAmount: amount}),
      hint: null,
    };
  const difference = toCents(change.priceChange.amount);
  const money = (cents: number) => centsMoney(cents, series.currency);
  return {
    detail: `Was ${money(toCents(amount) - difference)} · since ${shortDay(change.priceChange.since, today)}`,
    amount: money(toCents(amount)),
    hint:
      difference > 0
        ? {text: `${money(difference)} more`, tone: TONES[riseTone(series)]}
        : {text: `${money(-difference)} less`},
  };
}
