import type {ScopedBankTransactionBreakdownPeriod} from '@wisp/contracts';

import {toCents} from '@/features/dashboard/utils/money';
import {formatMonth} from '@/features/dashboard/utils/month';

const MONTH_BARS = 24;

export type CategoryBar = {
  unit: 'month' | 'year';
  key: string;
  tick: string;
  name: string;
  cents: number;
  known: boolean;
  complete: boolean;
  href: string;
};

export function categoryBars(
  periods: Pick<ScopedBankTransactionBreakdownPeriod, 'start' | 'complete' | 'total' | 'parts'>[],
  category: string,
  from: string,
  to: string,
  links: {monthHref: (month: string) => string; yearHref: (year: string) => string},
) {
  const months = periods
    .filter((period) => period.start.slice(0, 7) >= from && period.start.slice(0, 7) <= to)
    .map((period) => ({
      month: period.start.slice(0, 7),
      known: period.total !== null,
      complete: period.complete,
      cents: toCents(period.parts.find((part) => part.key === category)?.amount ?? '0'),
    }));
  const total = months.reduce((sum, point) => sum + point.cents, 0);
  const complete = months.filter((point) => point.complete);
  const average =
    complete.length < 2
      ? null
      : Math.round(complete.reduce((sum, point) => sum + point.cents, 0) / complete.length);
  if (months.length <= MONTH_BARS)
    return {
      total,
      average,
      unit: 'month' as const,
      bars: months.map((point): CategoryBar => ({
        unit: 'month',
        key: point.month,
        tick: formatMonth(point.month, 'MMM'),
        name: formatMonth(point.month),
        cents: point.cents,
        known: point.known,
        complete: point.complete,
        href: links.monthHref(point.month),
      })),
    };
  const years = new Map<string, {cents: number; months: typeof months}>();
  for (const point of months) {
    const year = point.month.slice(0, 4);
    const row = years.get(year) ?? {cents: 0, months: []};
    row.cents += point.cents;
    row.months.push(point);
    years.set(year, row);
  }
  return {
    total,
    average,
    unit: 'year' as const,
    bars: [...years.entries()].map(([year, row]): CategoryBar => ({
      unit: 'year',
      key: year,
      tick: year,
      name: year,
      cents: row.cents,
      known: row.months.some((point) => point.known),
      complete: row.months.length === 12 && row.months.every((point) => point.complete),
      href: links.yearHref(year),
    })),
  };
}
