import type {RecurringSeries} from '@wisp/contracts';
import {differenceInCalendarDays, format} from 'date-fns';

import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {formatMoney, formatWholeMoney} from '@/features/dashboard/utils/money';

export const isCounted = (series: Pick<RecurringSeries, 'hidden' | 'status'>) =>
  !series.hidden && series.status === 'ACTIVE';

export const isPast = (series: Pick<RecurringSeries, 'hidden' | 'status'>) =>
  series.hidden || series.status === 'ENDED';

/**
 * "€26.00 a month" when the payment amount alone does not say it: a non-monthly rhythm or a
 * foreign currency.
 */
export function formatMonthlyEquivalent(series: RecurringSeries, baseCurrency: string | null) {
  if (series.monthlyEquivalent === null) return null;
  if (series.cadence === 'MONTHLY' && series.currency === baseCurrency) return null;
  return `${formatMoney(series.monthlyEquivalent, baseCurrency)} a month`;
}

function daysUntil(date: string, asOf: string) {
  return differenceInCalendarDays(parseCalendarDate(date), parseCalendarDate(asOf));
}

export function formatRelativeDays(date: string, asOf: string) {
  const days = daysUntil(date, asOf);
  if (days < 0) return `${-days} ${days === -1 ? 'day' : 'days'} late`;
  if (days === 0) return 'today';
  if (days === 1) return 'tomorrow';
  return `in ${days} days`;
}

/** The `day` of the month `monthIndex` months after January `year`, or its last day when shorter. */
export function dayInMonth(year: number, monthIndex: number, day: number) {
  const first = new Date(year, monthIndex, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(day, last));
}

/**
 * The month a payment's chart bar sits in, as "yyyy-MM". On a calendar rhythm it is the month of the due day nearest
 * the payment however late, so a run of payments keeps one bar a month; a weekly or four-weekly payment sits in the
 * month it was made in. Counting uses `paymentMonth`.
 */
export function chartMonth(date: string, {anchorDay}: Pick<RecurringSeries, 'anchorDay'>): string {
  if (anchorDay === null) return date.slice(0, 7);
  const paid = parseCalendarDate(date);
  const nearest = [-1, 0, 1]
    .map((offset) => dayInMonth(paid.getFullYear(), paid.getMonth() + offset, anchorDay))
    .reduce((best, candidate) =>
      Math.abs(differenceInCalendarDays(candidate, paid)) <
      Math.abs(differenceInCalendarDays(best, paid))
        ? candidate
        : best,
    );
  return format(nearest, 'yyyy-MM');
}

/** Months between a calendar rhythm's due days, and how many days off one a payment may be and still pay it. */
const CALENDAR_RHYTHM: Partial<
  Record<RecurringSeries['cadence'], {months: number; toleranceDays: number}>
> = {
  MONTHLY: {months: 1, toleranceDays: 6},
  QUARTERLY: {months: 3, toleranceDays: 12},
  YEARLY: {months: 12, toleranceDays: 20},
};

const monthIndex = (date: string) => Number(date.slice(0, 4)) * 12 + Number(date.slice(5, 7)) - 1;

/**
 * The month a payment pays, as "yyyy-MM", by the API's rule: on a calendar rhythm, the nearest due day in the month
 * before, of or after the payment within tolerance, so one taken a few days early or late across a month boundary
 * pays the month it was due in. Any other payment pays the month it was made in.
 */
export function paymentMonth(
  date: string,
  series: Pick<RecurringSeries, 'cadence' | 'anchorDay' | 'nextExpectedDate'>,
): string {
  const rhythm = CALENDAR_RHYTHM[series.cadence];
  if (series.anchorDay === null || !rhythm) return date.slice(0, 7);
  const {anchorDay} = series;
  const {months, toleranceDays} = rhythm;
  const cycle = monthIndex(series.nextExpectedDate) % months;
  const paid = parseCalendarDate(date);
  const distance = (slot: Date) => Math.abs(differenceInCalendarDays(slot, paid));
  const slot = [-1, 0, 1]
    .map((offset) => monthIndex(date) + offset)
    .filter((index) => (((index - cycle) % months) + months) % months === 0)
    .map((index) => dayInMonth(Math.floor(index / 12), index % 12, anchorDay))
    .filter((candidate) => distance(candidate) <= toleranceDays)
    .sort((a, b) => distance(a) - distance(b))[0];
  return slot ? format(slot, 'yyyy-MM') : date.slice(0, 7);
}

export const formatEstimate = (value: string | number, currency: string | null) =>
  `about ${formatWholeMoney(value, currency)}`;

export function formatAmount(
  series: Pick<RecurringSeries, 'amountKind' | 'typicalAmount' | 'currency'>,
) {
  return series.amountKind === 'VARIABLE'
    ? formatEstimate(series.typicalAmount, series.currency)
    : formatMoney(series.typicalAmount, series.currency);
}

export function formatPriceChange(
  {amount, since}: {amount: string; since: string},
  currency: string,
) {
  const value = Number(amount);
  return `${value < 0 ? '−' : '+'}${formatMoney(Math.abs(value), currency)} since ${format(parseCalendarDate(since), 'MMM')}`;
}
