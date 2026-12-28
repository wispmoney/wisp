import {
  type CashFlowInterval,
  REPORT_CUSTOM_PERIOD_MAX_DAYS,
  type ReportPeriodQuery,
} from '@wisp/contracts';
import {differenceInCalendarDays, format, parseISO, startOfWeek} from 'date-fns';

import {FOUR_DIGIT_YEAR, daysAfter, hasFourDigitYear} from '@/utils/day-labels';

import {monthsAfter, ownerMonthStart} from './owner-months';

export type DayRange = {from: string; to: string};

export const MONTHS_IN = {month: 1, quarter: 3, year: 12} as const;

export function periodAround(interval: CashFlowInterval, date: string, startDay: number): DayRange {
  if (interval === 'week') {
    const from = format(startOfWeek(parseISO(date), {weekStartsOn: 1}), 'yyyy-MM-dd');
    return {from, to: daysAfter(from, 6)};
  }
  const month = ownerMonthStart(date, startDay);
  const monthsIn = (Number(month.slice(5, 7)) - 1) % MONTHS_IN[interval];
  const from = monthsAfter(month, -monthsIn, startDay);
  return {from, to: daysAfter(monthsAfter(from, MONTHS_IN[interval], startDay), -1)};
}

export const daysIn = ({from, to}: DayRange) =>
  differenceInCalendarDays(parseISO(to), parseISO(from)) + 1;

export function neighbour(
  interval: ReportPeriodQuery['interval'],
  {from, to}: DayRange,
  direction: -1 | 1,
  startDay: number,
): DayRange {
  if (interval === 'custom') {
    const days = daysIn({from, to}) * direction;
    return {from: daysAfter(from, days), to: daysAfter(to, days)};
  }
  return periodAround(interval, direction < 0 ? daysAfter(from, -1) : daysAfter(to, 1), startDay);
}

export type RangeProblem = {field: 'from' | 'to'; text: string};

export const RANGE_PROBLEMS = {
  missing: 'Choose a date.',
  longYear: FOUR_DIGIT_YEAR,
  startsLater: 'Choose today or an earlier day.',
  endsFirst: 'This is before the first day.',
  tooLong: `Choose at most ${REPORT_CUSTOM_PERIOD_MAX_DAYS.toLocaleString('en')} days.`,
} as const;

export function rangeProblem({from, to}: DayRange, today: string): RangeProblem | null {
  if (!from) return {field: 'from', text: RANGE_PROBLEMS.missing};
  if (!hasFourDigitYear(from)) return {field: 'from', text: RANGE_PROBLEMS.longYear};
  if (from > today) return {field: 'from', text: RANGE_PROBLEMS.startsLater};
  if (!to) return {field: 'to', text: RANGE_PROBLEMS.missing};
  if (!hasFourDigitYear(to)) return {field: 'to', text: RANGE_PROBLEMS.longYear};
  if (to < from) return {field: 'to', text: RANGE_PROBLEMS.endsFirst};
  if (daysIn({from, to}) > REPORT_CUSTOM_PERIOD_MAX_DAYS)
    return {field: 'to', text: RANGE_PROBLEMS.tooLong};
  return null;
}
