import type {RecurringChange} from '@wisp/contracts';

import type {FittingTexts} from '@/components/core/fitting-text';
import {formatAmount, riseTone} from '@/features/banking/utils/recurring-format';
import {centsMoney, toCents} from '@/utils/money';

import type {Hint} from './price-hint';
import {shortDay} from './words';

const TONES = {warning: 'attention', success: 'positive'} as const;

export function changeRow(
  change: RecurringChange,
  today: string,
): {detail: FittingTexts; amount: string; hint: Hint | null} {
  const {series, amount} = change;
  if (change.kind === 'NEW_SERIES') {
    const day = shortDay(change.firstDate, today);
    return {
      detail: [{text: `New · first paid ${day}`}, {text: `New · ${day}`}, {text: 'New'}],
      amount: formatAmount({...series, typicalAmount: amount}),
      hint: null,
    };
  }
  const difference = toCents(change.priceChange.amount);
  const money = (cents: number) => centsMoney(cents, series.currency);
  const was = `Was ${money(toCents(amount) - difference)}`;
  return {
    detail: [{text: `${was} · since ${shortDay(change.priceChange.since, today)}`}, {text: was}],
    amount: money(toCents(amount)),
    hint:
      difference > 0
        ? {text: `${money(difference)} more`, tone: TONES[riseTone(series)]}
        : {text: `${money(-difference)} less`},
  };
}
