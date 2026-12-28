import type {RecurringChange} from '@wisp/contracts';

import type {FittingTexts} from '@/components/core/fitting-text';
import {formatAmount} from '@/features/banking/utils/recurring-format';
import {dayLabelSeenFrom} from '@/utils/day-labels';
import {centsMoney, toCents} from '@/utils/money';

import {type Hint, riseHintTone} from './price-hint';

export function changeRow(
  change: RecurringChange,
  today: string,
): {detail: FittingTexts; amount: string; hint: Hint | null} {
  const {series, amount} = change;
  if (change.kind === 'NEW_SERIES') {
    const day = dayLabelSeenFrom(change.firstDate, today);
    return {
      detail: [{text: `New · first paid ${day}`}, {text: `New · ${day}`}],
      amount: formatAmount({...series, typicalAmount: amount}),
      hint: null,
    };
  }
  const difference = toCents(change.priceChange.amount);
  const money = (cents: number) => centsMoney(cents, series.currency);
  const was = `Was ${money(toCents(amount) - difference)}`;
  return {
    detail: [{text: `${was} · since ${dayLabelSeenFrom(change.priceChange.since, today)}`}],
    amount: money(toCents(amount)),
    hint:
      difference > 0
        ? {text: `${money(difference)} more`, tone: riseHintTone(series)}
        : {text: `${money(-difference)} less`},
  };
}
