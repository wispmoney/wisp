import type {RecurringSeriesDirection} from '@wisp/contracts';
import {differenceInCalendarDays, format} from 'date-fns';

import type {FittingTexts} from '@/components/core/fitting-text';
import type {MonthItem} from '@/features/banking/utils/recurring-month';
import {countLabel} from '@/features/merchants/utils/merchant-format';
import {formatMoney, formatWholeMoney} from '@/utils/money';
import {parseCalendarDate} from '@/utils/month';

import {type KindSchedule, sumCents} from './schedule';

export const paymentsLabel = (count: number) => countLabel(count, 'payment');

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

const MONTH_LINE = {
  EXPENSE: {left: 'left to pay', done: 'paid'},
  INCOME: {left: 'still to come', done: 'received'},
} as const;

export function monthLine(
  {leftCents, paidCents}: KindSchedule,
  direction: RecurringSeriesDirection,
  today: string,
  currency: string | null,
): {whole: FittingTexts; halves: [FittingTexts, FittingTexts]} {
  const month = monthName(today);
  const {left, done} = MONTH_LINE[direction];
  const exact = (cents: number) => formatMoney(cents / 100, currency);
  const whole = (cents: number) => formatWholeMoney(cents / 100, currency);
  return {
    whole: [
      {text: `${exact(leftCents)} ${left} in ${month} · ${exact(paidCents)} ${done}`},
      {text: `${whole(leftCents)} ${left} in ${month} · ${whole(paidCents)} ${done}`},
      {text: `${whole(leftCents)} ${left} · ${whole(paidCents)} ${done}`},
    ],
    halves: [
      [
        {text: `${exact(leftCents)} ${left} in ${month}`},
        {text: `${whole(leftCents)} ${left} in ${month}`},
        {text: `${whole(leftCents)} ${left}`},
      ],
      [{text: `${exact(paidCents)} ${done}`}, {text: `${whole(paidCents)} ${done}`}],
    ],
  };
}

export function signedTotal(
  items: readonly MonthItem[],
  direction: RecurringSeriesDirection,
  currency: string | null,
) {
  if (items.every(({cents}) => cents === null)) return null;
  return `${direction === 'INCOME' ? '+' : ''}${formatMoney(sumCents(items) / 100, currency)}`;
}

export const dayTotal = (...[items, ...rest]: Parameters<typeof signedTotal>) =>
  [paymentsLabel(items.length), signedTotal(items, ...rest)].filter(Boolean).join(' · ');

export function leftOutLine(count: number) {
  return `${count} more ${count === 1 ? 'is' : 'are'} left out of the figures until their payments are converted.`;
}
