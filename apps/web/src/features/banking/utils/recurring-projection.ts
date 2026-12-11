import type {RecurringCadence, RecurringSeries} from '@wisp/contracts';
import {addDays, format} from 'date-fns';

import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {toCents} from '@/features/dashboard/utils/money';

import {isCounted} from './recurring-format';

/** One calendar month's expected bills: the known base-currency cents, every payment, and those not converted yet. */
export type ProjectedMonth = {month: string; cents: number; count: number; unconverted: number};

const HORIZON = 12;
const MONTHS: Partial<Record<RecurringCadence, number>> = {MONTHLY: 1, QUARTERLY: 3, YEARLY: 12};
const DAYS: Partial<Record<RecurringCadence, number>> = {WEEKLY: 7, FOUR_WEEKLY: 28};

type Projected = Pick<
  RecurringSeries,
  | 'direction'
  | 'status'
  | 'hidden'
  | 'cadence'
  | 'currency'
  | 'typicalAmount'
  | 'nextExpectedDate'
  | 'monthlyEquivalent'
  | 'thisMonth'
  | 'nextMonth'
>;

const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;
const monthOf = (index: number) =>
  `${Math.floor(index / 12)}-${String((index % 12) + 1).padStart(2, '0')}`;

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
 * A future payment's usual amount in base-currency cents, null until converted. The API gives it on each payment due
 * this month or next. Only a quarterly or yearly bill can have none due then, and its `monthlyEquivalent` is always its
 * usual amount spread over its rhythm, never this month's actual payment.
 */
function usualCents(bill: Projected, baseCurrency: string | null) {
  const due = [...(bill.thisMonth?.due ?? []), ...(bill.nextMonth?.due ?? [])][0];
  if (due) return due.amount === null ? null : toCents(due.amount);
  if (bill.currency === baseCurrency) return toCents(bill.typicalAmount);
  if (bill.monthlyEquivalent === null) return null;
  return toCents(bill.monthlyEquivalent) * (MONTHS[bill.cadence] ?? 1);
}

/**
 * The bills each of the twelve calendar months from `asOf`'s is expected to bring: those paid for this month or, early,
 * for next month, then every active bill's payments from its next expected date on, by its rhythm, each at its usual
 * amount. A payment expected before this month is still due, so it counts in this month, as This month lists it.
 */
export function projectBills(
  series: Projected[],
  asOf: string,
  baseCurrency: string | null,
): ProjectedMonth[] {
  const first = monthIndex(asOf);
  const months = Array.from({length: HORIZON}, (_, offset) => ({
    month: monthOf(first + offset),
    cents: 0,
    count: 0,
    unconverted: 0,
  }));
  const add = (index: number, cents: number | null) => {
    const month = months[Math.max(index, first) - first];
    month.count += 1;
    if (cents === null) month.unconverted += 1;
    else month.cents += cents;
  };
  for (const bill of series) {
    if (bill.direction !== 'EXPENSE' || !isCounted(bill)) continue;
    const each = usualCents(bill, baseCurrency);
    const paid = [bill.thisMonth?.paid ?? [], bill.nextMonth?.paid ?? []];
    paid.forEach((payments, offset) => {
      for (const {amount} of payments)
        add(first + offset, amount === null ? null : toCents(amount));
    });
    for (const index of paymentMonths(bill.cadence, bill.nextExpectedDate, first + HORIZON - 1))
      add(index, each);
  }
  return months;
}
