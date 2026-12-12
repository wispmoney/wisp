import type {BankTransactionBreakdownPart, BankTransactionBreakdownPeriod} from '@wisp/contracts';

import {toCents} from '@/features/dashboard/utils/money';
import type {MonthPoint} from '@/features/dashboard/utils/overview';

const within = (month: string, from: string, to: string) => month >= from && month <= to;

export const sliceMonths = (months: MonthPoint[], from: string, to: string) =>
  months.filter(({month}) => within(month, from, to));

/** In, out and kept over months, in cents. */
export function flowTotals(months: MonthPoint[]) {
  const income = months.reduce((sum, point) => sum + point.income, 0);
  const spending = months.reduce((sum, point) => sum + point.spending, 0);
  return {income, spending, kept: income - spending};
}

/** Every part of the months `from` through `to` summed by key, largest first; parts that net to zero are left out. */
export function sumParts(
  periods: BankTransactionBreakdownPeriod[],
  from: string,
  to: string,
): BankTransactionBreakdownPart[] {
  const byKey = new Map<string, {part: BankTransactionBreakdownPart; cents: number}>();
  // Oldest first, so a source keeps its latest name and logo.
  for (const period of periods.filter((item) => within(item.start.slice(0, 7), from, to)))
    for (const part of period.parts) {
      const cents = (byKey.get(part.key)?.cents ?? 0) + toCents(part.amount);
      byKey.set(part.key, {part, cents});
    }
  return [...byKey.values()]
    .filter(({cents}) => cents !== 0)
    .sort((left, right) => right.cents - left.cents)
    .map(({part, cents}) => ({...part, amount: (cents / 100).toFixed(2)}));
}
