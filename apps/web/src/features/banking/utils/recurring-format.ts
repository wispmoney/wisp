import type {RecurringPriceChange, RecurringSeries} from '@wisp/contracts';
import {differenceInCalendarDays, format} from 'date-fns';

import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {formatMoney, formatWholeMoney} from '@/features/dashboard/utils/money';

export const isCounted = (series: Pick<RecurringSeries, 'hidden' | 'status'>) =>
  !series.hidden && series.status === 'ACTIVE';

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
function dayInMonth(year: number, monthIndex: number, day: number) {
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

export const formatEstimate = (value: string | number, currency: string | null) =>
  `about ${formatWholeMoney(value, currency)}`;

export function formatAmount(
  series: Pick<RecurringSeries, 'amountKind' | 'typicalAmount' | 'currency'>,
) {
  return series.amountKind === 'VARIABLE'
    ? formatEstimate(series.typicalAmount, series.currency)
    : formatMoney(series.typicalAmount, series.currency);
}

/** Income carries a plus, after the "about" of an estimate: "about +€883". */
export const signed = ({direction}: Pick<RecurringSeries, 'direction'>, text: string) =>
  direction === 'INCOME' ? text.replace(/^(about )?/, '$1+') : text;

/** A rise is a warning for a bill and good news for income. */
export const riseTone = ({direction}: Pick<RecurringSeries, 'direction'>) =>
  direction === 'INCOME' ? ('success' as const) : ('warning' as const);

export const newSeriesTitle = (name: string) => `New recurring payment: ${name}`;

export function priceChangeTitle(
  {name, currency}: Pick<RecurringSeries, 'name' | 'currency'>,
  {amount}: RecurringPriceChange,
) {
  const value = Number(amount);
  return `${name} went ${value < 0 ? 'down' : 'up'} ${formatMoney(Math.abs(value), currency)}`;
}

export function formatPriceChange(
  {amount, since}: {amount: string; since: string},
  currency: string,
) {
  const value = Number(amount);
  return `${value < 0 ? '−' : '+'}${formatMoney(Math.abs(value), currency)} since ${format(parseCalendarDate(since), 'MMM')}`;
}
