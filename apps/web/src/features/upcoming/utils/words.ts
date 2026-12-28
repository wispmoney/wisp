import type {RecurringSeriesDirection} from '@wisp/contracts';
import {differenceInCalendarDays, format} from 'date-fns';

import type {FittingTexts} from '@/components/core/fitting-text';
import {type MonthItem, itemAmount} from '@/features/banking/utils/recurring-month';
import {countLabel} from '@/features/merchants/utils/merchant-format';
import {formatMoney, formatWholeMoney} from '@/utils/money';
import {parseCalendarDate} from '@/utils/month';

import {KINDS, sumCents} from './schedule';

export const OFFLINE = 'Offline\u00a0· Connect to change this';

export const paymentsLabel = (count: number) => countLabel(count, 'payment');
export const windowCount = (count: number, direction: RecurringSeriesDirection) =>
  `${countLabel(count, direction === 'INCOME' ? 'payment' : 'bill')} in the next 30 days`;

export const monthYear = (date: string) => format(parseCalendarDate(date), 'MMM yyyy');
export const monthName = (date: string) => format(parseCalendarDate(date), 'MMMM');

const withYearUnless = (date: string, today: string, pattern: string) =>
  format(
    parseCalendarDate(date),
    date.slice(0, 4) === today.slice(0, 4) ? pattern : `${pattern} yyyy`,
  );

export const shortDay = (date: string, today: string) => withYearUnless(date, today, 'd MMM');
export const monthTitle = (month: string, today: string) =>
  withYearUnless(`${month}-01`, today, 'MMMM');

export function dayName(date: string, today: string) {
  const ahead = differenceInCalendarDays(parseCalendarDate(date), parseCalendarDate(today));
  if (ahead === 0) return 'Today';
  if (ahead === 1) return 'Tomorrow';
  return format(parseCalendarDate(date), 'EEEE d MMMM');
}

export function lateDetail(date: string, today: string): FittingTexts {
  const days = differenceInCalendarDays(parseCalendarDate(today), parseCalendarDate(date));
  const late = `${countLabel(days, 'day')} late`;
  return [{text: `Expected ${shortDay(date, today)} · ${late}`}, {text: late}];
}

export const signedCents = (
  cents: number,
  direction: RecurringSeriesDirection,
  currency: string | null,
) => `${direction === 'INCOME' && cents > 0 ? '+' : ''}${formatMoney(cents / 100, currency)}`;

export function signedTotal(
  items: readonly MonthItem[],
  direction: RecurringSeriesDirection,
  currency: string | null,
) {
  if (items.every(({cents}) => cents === null)) return null;
  return signedCents(sumCents(items), direction, currency);
}

export const hasEstimate = (items: readonly MonthItem[]) =>
  items.some(({kind, series}) => kind !== 'paid' && series.amountKind === 'VARIABLE');

export const signOf = (direction: RecurringSeriesDirection) => (direction === 'INCOME' ? '+' : '');
export const aboutAmount = (
  value: number,
  direction: RecurringSeriesDirection,
  currency: string | null,
) => `about ${signOf(direction)}${formatWholeMoney(value, currency)}`;

export function exactAmount(
  items: readonly MonthItem[],
  direction: RecurringSeriesDirection,
  currency: string | null,
) {
  if (items.length === 1) return itemAmount(items[0], currency);
  const counted = items.filter(({cents}) => cents !== null);
  if (counted.length === 0) return undefined;
  return hasEstimate(counted)
    ? aboutAmount(sumCents(counted) / 100, direction, currency)
    : signedCents(sumCents(counted), direction, currency);
}

const kindCount = (count: number, direction: RecurringSeriesDirection) =>
  countLabel(count, direction === 'INCOME' ? 'income payment' : 'bill');

function spokenKind(
  items: readonly MonthItem[],
  direction: RecurringSeriesDirection,
  currency: string | null,
) {
  const uncounted = items.filter(({cents}) => cents === null).length;
  return [
    kindCount(items.length, direction),
    exactAmount(items, direction, currency),
    uncounted > 0 && `${uncounted} not counted yet`,
    items.some(({kind}) => kind === 'late') && 'late',
  ]
    .filter(Boolean)
    .join(', ');
}

export const spokenPayments = (items: readonly MonthItem[], currency: string | null) =>
  KINDS.map((kind) => ({kind, own: items.filter(({series}) => series.direction === kind)}))
    .filter(({own}) => own.length > 0)
    .map(({kind, own}) => spokenKind(own, kind, currency))
    .join(', ');

export function leftOutLine(count: number) {
  return `${count} more ${count === 1 ? 'is' : 'are'} left out of the figures until their payments are converted.`;
}
