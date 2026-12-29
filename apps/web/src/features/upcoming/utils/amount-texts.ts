import type {RecurringSeriesDirection} from '@wisp/contracts';

import type {DayAmount} from '@/components/core/use-amount-length';
import {formatEstimate, signed} from '@/features/banking/utils/recurring-format';
import type {MonthItem} from '@/features/banking/utils/recurring-month';
import {formatCompactMoney, formatWholeMoney} from '@/utils/money';

import {sumCents} from './schedule';
import {exactAmount, hasEstimate} from './words';

export function amountTexts(
  value: number,
  currency: string | null,
  {
    direction,
    exact,
    isEstimate,
  }: {direction: RecurringSeriesDirection; exact: string; isEstimate: boolean},
): DayAmount['texts'] {
  const whole = (unit: string | null) => signed({direction}, formatWholeMoney(value, unit));
  const shortFrom = (least: number, unit: string | null, digits = 1) =>
    value < least ? whole(unit) : signed({direction}, formatCompactMoney(value, unit, digits));
  return {
    exact,
    wholeOrAbout: isEstimate
      ? signed({direction}, formatEstimate(value, currency))
      : whole(currency),
    whole: whole(currency),
    wholeNoCurrency: whole(null),
    shortFrom10k: shortFrom(10_000, currency),
    shortFrom10kNoCurrency: shortFrom(10_000, null),
    shortestFrom10kNoCurrency: shortFrom(10_000, null, 0),
    shortFrom1k: shortFrom(1000, currency),
    shortFrom1kNoCurrency: shortFrom(1000, null),
  };
}

export function dayAmount(
  items: readonly MonthItem[],
  direction: RecurringSeriesDirection,
  baseCurrency: string | null,
): DayAmount | undefined {
  const [first] = items;
  const exact = exactAmount(items, direction, baseCurrency);
  if (!first || exact === undefined) return undefined;
  const counted = items.filter(({cents}) => cents !== null);
  const {series} = first;
  const isCounted = counted.length > 0;
  const value = isCounted ? sumCents(counted) / 100 : Number(series.typicalAmount);
  const currency = isCounted ? baseCurrency : series.currency;
  const isEstimate = hasEstimate(isCounted ? counted : items);
  return {
    texts: amountTexts(value, currency, {direction, exact, isEstimate}),
    needsCurrency: currency !== baseCurrency,
  };
}
