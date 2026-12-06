import type {BankTransaction, RecurringSeries} from '@wisp/contracts';
import {addMonths, addWeeks, format} from 'date-fns';

import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';

import {dayInMonth, paidMonth} from './recurring-format';

/** `before`: the period ended before the series' first payment. */
export type PeriodState = 'paid' | 'late' | 'due' | 'none' | 'before';

export type PaymentPeriod = {
  /** "Sep", "Jul–Sep" or "2026". */
  label: string;
  current: boolean;
  state: PeriodState;
  /** Payment dates made in the period, oldest first. */
  paid: string[];
  /** Dates still expected in the period, oldest first. */
  due: string[];
  late: number;
};

/** Months a period spans: a quarterly or yearly series is judged per quarter or year, the rest per month. */
const SPAN: Record<RecurringSeries['cadence'], number> = {
  WEEKLY: 1,
  FOUR_WEEKLY: 1,
  MONTHLY: 1,
  QUARTERLY: 3,
  YEARLY: 12,
};

/** The period's first month as an index of months since year 0. */
const periodOf = (month: string, span: number) => {
  const [year, m] = month.split('-').map(Number);
  const index = year * 12 + m - 1;
  return index - (index % span);
};

function periodLabel(start: number, span: number) {
  const first = new Date(Math.floor(start / 12), start % 12, 1);
  if (span === 12) return format(first, 'yyyy');
  if (span === 3) return `${format(first, 'MMM')}–${format(addMonths(first, 2), 'MMM')}`;
  return format(first, 'MMM');
}

/** Days a quarterly or yearly payment may be off its billing day and still pay that slot, as the API allows. */
const TOLERANCE_DAYS: Partial<Record<RecurringSeries['cadence'], number>> = {
  QUARTERLY: 12,
  YEARLY: 20,
};

const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

/**
 * Expected dates from `from`, one rhythm apart, for about 14 months. A calendar rhythm keeps `from`'s day of the
 * month, as the API projects them.
 */
function expectedDates(series: RecurringSeries, from: string) {
  const start = parseCalendarDate(from);
  return Array.from({length: series.cadence === 'WEEKLY' ? 60 : 15}, (_, step) => {
    if (series.cadence === 'WEEKLY') return addWeeks(start, step);
    if (series.cadence === 'FOUR_WEEKLY') return addWeeks(start, step * 4);
    return dayInMonth(
      start.getFullYear(),
      start.getMonth() + step * SPAN[series.cadence],
      start.getDate(),
    );
  }).map((date) => format(date, 'yyyy-MM-dd'));
}

/**
 * The month a quarterly or yearly payment pays: the nearest of its billing months next to the one it was made in, as
 * the API places it, so a payment made a few days early still pays its own quarter or year.
 */
function billedMonth(series: RecurringSeries, date: string, span: number) {
  const cycle = monthIndex(series.nextExpectedDate) % span;
  const day = series.anchorDay ?? Number(series.nextExpectedDate.slice(8, 10));
  const paid = monthIndex(date);
  const distance = (index: number) =>
    Math.abs(
      dayInMonth(Math.floor(index / 12), index % 12, day).getTime() -
        parseCalendarDate(date).getTime(),
    );
  const tolerance = (TOLERANCE_DAYS[series.cadence] ?? 0) * 86_400_000;
  const slot = [paid - 1, paid, paid + 1]
    .filter((index) => (((index - cycle) % span) + span) % span === 0)
    .filter((index) => distance(index) <= tolerance)
    .sort((a, b) => distance(a) - distance(b))[0];
  const month = slot ?? paid;
  return `${Math.floor(month / 12)}-${String((month % 12) + 1).padStart(2, '0')}`;
}

/**
 * The last, the current and the next period of a counted series: what was paid in each, what is still expected and
 * whether it is late. A late payment counts in the current period, where the series' month places it too.
 */
export function paymentPeriods(
  series: RecurringSeries,
  payments: BankTransaction[],
  asOf: string,
): PaymentPeriod[] | null {
  if (series.thisMonth === null) return null;
  const span = SPAN[series.cadence];
  const now = periodOf(asOf.slice(0, 7), span);
  const paidDates = payments
    .map((tx) => tx.bookingDate ?? tx.transactionDate)
    .filter((date): date is string => !!date)
    .sort();
  const late = series.flags.includes('LATE');
  const expected = expectedDates(series, series.nextExpectedDate);
  const began = periodOf(
    span === 1 ? paidMonth(series.firstDate, series) : billedMonth(series, series.firstDate, span),
    span,
  );

  return [now - span, now, now + span].map((start) => {
    const current = start === now;
    const inPeriod = (date: string) =>
      periodOf(span === 1 ? paidMonth(date, series) : billedMonth(series, date, span), span) ===
      start;
    let paid = paidDates.filter(inPeriod);
    let due: string[];
    let lateCount = 0;
    if (current && span === 1) {
      // This month as the page's totals count it.
      paid = series.thisMonth!.paid.map(({date}) => date);
      due = series.thisMonth!.due.map(({date}) => date);
      lateCount = series.thisMonth!.due.filter((payment) => payment.late).length;
    } else if (current) {
      due = expected.filter((date, index) => inPeriod(date) || (index === 0 && late));
      lateCount = late ? 1 : 0;
    } else if (start > now) {
      due = expected.filter((date, index) => inPeriod(date) && !(index === 0 && late));
    } else {
      due = [];
    }
    let state: PeriodState = 'none';
    if (lateCount > 0) state = 'late';
    else if (due.length > 0) state = 'due';
    else if (paid.length > 0) state = 'paid';
    else if (start < began) state = 'before';
    return {label: periodLabel(start, span), current, state, paid, due, late: lateCount};
  });
}
