import type {RecurringPriceChange, RecurringSeries} from '@wisp/contracts';
import {differenceInCalendarDays, format} from 'date-fns';

import {withoutIbans} from '@/utils/account-numbers';
import {unlessHidden} from '@/utils/hidden-amounts';
import {formatMoney, formatWholeMoney} from '@/utils/money';
import {parseCalendarDate} from '@/utils/month';

export const isCounted = (series: Pick<RecurringSeries, 'hidden' | 'status'>) =>
  !series.hidden && series.status === 'ACTIVE';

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

function dayInMonth(year: number, monthIndex: number, day: number) {
  const first = new Date(year, monthIndex, 1);
  const last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
  return new Date(first.getFullYear(), first.getMonth(), Math.min(day, last));
}

function nearestDueDay(paid: Date, anchorDay: number) {
  return [-1, 0, 1]
    .map((offset) => dayInMonth(paid.getFullYear(), paid.getMonth() + offset, anchorDay))
    .reduce((best, candidate) =>
      Math.abs(differenceInCalendarDays(candidate, paid)) <
      Math.abs(differenceInCalendarDays(best, paid))
        ? candidate
        : best,
    );
}

export function chartMonth(date: string, {anchorDay}: Pick<RecurringSeries, 'anchorDay'>): string {
  if (anchorDay === null) return date.slice(0, 7);
  return format(nearestDueDay(parseCalendarDate(date), anchorDay), 'yyyy-MM');
}

export const formatEstimate = (value: string | number, currency: string | null) =>
  unlessHidden('about ', '') + formatWholeMoney(value, currency);

export function formatAmount(
  series: Pick<RecurringSeries, 'amountKind' | 'typicalAmount' | 'currency'>,
) {
  return series.amountKind === 'VARIABLE'
    ? formatEstimate(series.typicalAmount, series.currency)
    : formatMoney(series.typicalAmount, series.currency);
}

export const signed = ({direction}: Pick<RecurringSeries, 'direction'>, text: string) =>
  direction === 'INCOME' ? unlessHidden(text.replace(/^(about )?/, '$1+'), text) : text;

export const riseTone = ({direction}: Pick<RecurringSeries, 'direction'>) =>
  direction === 'INCOME' ? ('success' as const) : ('warning' as const);

export const newSeriesTitle = (name: string) => `New recurring payment: ${name}`;

export type PriceChangeWords = {name: string; change: string};

export function priceChangeWords(
  {name, currency}: Pick<RecurringSeries, 'name' | 'currency'>,
  {amount}: RecurringPriceChange,
): PriceChangeWords {
  const value = Number(amount);
  const went = value < 0 ? 'went down' : 'went up';
  return {
    name: withoutIbans(name),
    change: unlessHidden(`${went} ${formatMoney(Math.abs(value), currency)}`, went),
  };
}

export function formatPriceChange(
  {amount, since}: {amount: string; since: string},
  currency: string,
) {
  const value = Number(amount);
  const month = format(parseCalendarDate(since), 'MMM');
  return unlessHidden(
    `${value < 0 ? '−' : '+'}${formatMoney(Math.abs(value), currency)} since ${month}`,
    `Went ${value < 0 ? 'down' : 'up'} in ${month}`,
  );
}
