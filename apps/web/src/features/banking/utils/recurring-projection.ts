import type {RecurringCadence, RecurringSeries} from '@wisp/contracts';
import {addDays, format} from 'date-fns';

import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {toCents} from '@/features/dashboard/utils/money';

import {isCounted} from './recurring-format';

/** One calendar month's expected bills, in base-currency cents. */
export type ProjectedMonth = {month: string; cents: number; count: number};

/** Payments in a month, as the API turns a payment into `monthlyEquivalent`. */
const PAYMENTS_PER_MONTH: Record<RecurringCadence, number> = {
  WEEKLY: 52 / 12,
  FOUR_WEEKLY: 13 / 12,
  MONTHLY: 1,
  QUARTERLY: 1 / 3,
  YEARLY: 1 / 12,
};
const MONTHS: Partial<Record<RecurringCadence, number>> = {MONTHLY: 1, QUARTERLY: 3, YEARLY: 12};
const DAYS: Partial<Record<RecurringCadence, number>> = {WEEKLY: 7, FOUR_WEEKLY: 28};

type Projected = Pick<
  RecurringSeries,
  | 'direction'
  | 'status'
  | 'hidden'
  | 'cadence'
  | 'nextExpectedDate'
  | 'monthlyEquivalent'
  | 'thisMonth'
>;

const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const monthOf = (index: number) =>
  `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;

/** Each expected payment's month index, from `next` on, through `last`. */
function paymentMonths(cadence: RecurringCadence, next: string, last: number) {
  const months: number[] = [];
  const step = MONTHS[cadence];
  if (step) {
    for (let index = monthIndex(next); index <= last; index += step) months.push(index);
    return months;
  }
  for (let day = parseCalendarDate(next); ; day = addDays(day, DAYS[cadence]!)) {
    const index = monthIndex(format(day, 'yyyy-MM'));
    if (index > last) return months;
    months.push(index);
  }
}

/**
 * The bills each of the `count` calendar months from `asOf`'s is expected to bring: this month's paid ones, then every
 * active bill's payments from its next expected date on, by its rhythm. A payment expected before this month is still
 * due, so it counts in this month, as This month lists it. Each payment costs the bill's `monthlyEquivalent` spread
 * over its rhythm; a bill without one, still converting, is left out, as it is from the monthly total.
 */
export function projectBills(series: Projected[], asOf: string, count = 12): ProjectedMonth[] {
  const first = monthIndex(asOf);
  const months = Array.from({length: count}, (_, offset) => ({
    month: monthOf(first + offset),
    cents: 0,
    count: 0,
  }));
  const add = (index: number, cents: number) => {
    const month = months[Math.max(index, first) - first];
    month.cents += cents;
    month.count += 1;
  };
  for (const bill of series) {
    if (bill.direction !== 'EXPENSE' || !isCounted(bill) || bill.monthlyEquivalent === null)
      continue;
    const each = Math.round(toCents(bill.monthlyEquivalent) / PAYMENTS_PER_MONTH[bill.cadence]);
    for (const paid of bill.thisMonth?.paid ?? [])
      add(first, paid.amount === null ? each : toCents(paid.amount));
    for (const index of paymentMonths(bill.cadence, bill.nextExpectedDate, first + count - 1))
      add(index, each);
  }
  return months;
}
