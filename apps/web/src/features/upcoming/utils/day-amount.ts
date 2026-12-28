import type {RecurringSeriesDirection} from '@wisp/contracts';

import type {DayAmount} from '@/components/core/day-amount';
import type {MonthItem} from '@/features/banking/utils/recurring-month';
import {formatCompactMoney, formatWholeMoney} from '@/utils/money';

import {sumCents} from './schedule';
import {aboutAmount, exactAmount, hasEstimate, signOf} from './words';

const COMPACT_FROM = 10_000;

export function dayAmount(
  items: readonly MonthItem[],
  direction: RecurringSeriesDirection,
  baseCurrency: string | null,
): DayAmount | undefined {
  const exact = exactAmount(items, direction, baseCurrency);
  if (exact === undefined) return undefined;
  const counted = items.filter(({cents}) => cents !== null);
  const {series} = items[0];
  const isCounted = counted.length > 0;
  const value = isCounted ? sumCents(counted) / 100 : Number(series.typicalAmount);
  const currency = isCounted ? baseCurrency : series.currency;
  const sign = signOf(direction);
  const whole = `${sign}${formatWholeMoney(value, currency)}`;
  const short = (digits: number, unit: string | null, from = COMPACT_FROM) =>
    `${sign}${value < from ? formatWholeMoney(value, unit) : formatCompactMoney(value, unit, digits)}`;
  return {
    texts: {
      exact,
      rounded: hasEstimate(isCounted ? counted : items)
        ? aboutAmount(value, direction, currency)
        : whole,
      whole,
      bare: `${sign}${formatWholeMoney(value, null)}`,
      compact: short(1, currency),
      signShort: short(1, currency, 1000),
      bareCompact: short(1, null),
      bareShort: short(0, null),
      bareThousands: short(1, null, 1000),
    },
    needsCurrency: currency !== baseCurrency,
  };
}
