import {
  type PeriodInterval,
  type ReportPeriodQuery,
  SPENDING_COMPARISONS,
  type SpendingComparison,
} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

import {datedRangeLabel} from '@/utils/day-labels';
import {monthDates} from '@/utils/month';

import type {PeriodSearch} from '../types/report-search';
import {type DayRange, neighbour, periodAround, rangeProblem} from './report-period';

export type CalendarPeriod = string | number;

export type ShownPeriod = {
  query: ReportPeriodQuery;
  interval: PeriodInterval;
  start: string;
  end: string;
  name: string;
  isRunning: boolean;
};

export type Calendar = {today: string; startDay: number};

const isCalendarMonth = ({interval, start}: Pick<ShownPeriod, 'interval' | 'start'>) =>
  interval === 'month' && start.endsWith('-01');
const isCalendarYear = ({interval, start}: Pick<ShownPeriod, 'interval' | 'start'>) =>
  interval === 'year' && start.endsWith('-01-01');

function shown(interval: PeriodInterval, {from, to}: DayRange, today: string): ShownPeriod {
  const period = {interval, start: from, end: to};
  const name = () => {
    if (isCalendarMonth(period)) return format(parseISO(from), 'MMMM yyyy');
    if (isCalendarYear(period)) return from.slice(0, 4);
    return datedRangeLabel(from, to, today);
  };
  return {
    ...period,
    query: interval === 'custom' ? {interval, period: from, to} : {interval, period: from},
    name: name(),
    isRunning: to >= today,
  };
}

export function shownPeriod(
  {interval = 'month', period, to}: PeriodSearch,
  {today, startDay}: Calendar,
): ShownPeriod {
  if (period && period <= today) {
    if (interval !== 'custom')
      return shown(interval, periodAround(interval, period, startDay), today);
    const range = {from: period, to: to ?? ''};
    if (!rangeProblem(range, today)) return shown(interval, range, today);
  }
  return shown('month', periodAround('month', today, startDay), today);
}

export function besidePeriod(
  {interval, start, end}: ShownPeriod,
  direction: -1 | 1,
  {today, startDay}: Calendar,
) {
  return shown(interval, neighbour(interval, {from: start, to: end}, direction, startDay), today);
}

export const periodSearch = ({interval, period, to}: ReportPeriodQuery): PeriodSearch => ({
  interval: interval === 'month' ? undefined : interval,
  period,
  to,
});

export function calendarPeriodOf({start, end}: ShownPeriod): CalendarPeriod | null {
  const month = start.slice(0, 7);
  const year = start.slice(0, 4);
  if (start === `${month}-01` && end === monthDates(month).to) return month;
  return start === `${year}-01-01` && end === `${year}-12-31` ? Number(year) : null;
}

export const calendarSearch = (period: CalendarPeriod) =>
  typeof period === 'number'
    ? ({interval: 'year', period: `${period}-01-01`} as const)
    : {period: `${period}-01`};

export function shortName(period: ShownPeriod) {
  return isCalendarMonth(period) ? format(parseISO(period.start), 'MMM yyyy') : period.name;
}

export function comparisonsOf({interval}: ShownPeriod): readonly SpendingComparison[] {
  if (interval === 'custom') return ['previous'];
  return SPENDING_COMPARISONS.filter(
    (value) => value !== 'lastYear' || interval === 'month' || interval === 'quarter',
  );
}

export function comparisonOf(compare: SpendingComparison | undefined, period: ShownPeriod) {
  const offered = comparisonsOf(period);
  return compare && offered.includes(compare) ? compare : offered[0];
}

export function comparisonLabel({interval}: ShownPeriod, value: SpendingComparison) {
  const labels: Record<SpendingComparison, string> = {
    usual: `Usual ${interval}`,
    previous: `Previous ${interval}`,
    lastYear: `Same ${interval} last year`,
  };
  return labels[value];
}

export const comparisonChoices = (period: ShownPeriod) =>
  comparisonsOf(period).map((value) => ({value, label: comparisonLabel(period, value)}));

export function comparedPeriod(
  period: ShownPeriod,
  value: Exclude<SpendingComparison, 'usual'>,
  calendar: Calendar,
) {
  const inYear = period.interval === 'quarter' ? 4 : 12;
  const steps = value === 'previous' ? 1 : inYear;
  let earlier = period;
  for (let step = 0; step < steps; step++) earlier = besidePeriod(earlier, -1, calendar);
  return earlier;
}

export function comparedName(period: ShownPeriod, value: SpendingComparison, calendar: Calendar) {
  if (value === 'usual') return 'usual';
  const earlier = comparedPeriod(period, value, calendar);
  return value === 'previous' && isCalendarMonth(earlier)
    ? format(parseISO(earlier.start), 'MMMM')
    : earlier.name;
}

export const monthNames = (
  {start}: ShownPeriod,
  nameOf: (period: ShownPeriod) => string,
  today: string,
) =>
  Array.from({length: 12}, (_, month) => {
    const from = format(new Date(Number(start.slice(0, 4)), month, 1), 'yyyy-MM-dd');
    return nameOf(shown('month', {from, to: from}, today));
  });

export const LONGEST_RANGE_IN_A_YEAR = '28 Sep – 28 Sep';

export function longestNames(
  period: ShownPeriod,
  nameOf: (period: ShownPeriod) => string,
  today: string,
) {
  if (isCalendarMonth(period)) return monthNames(period, nameOf, today);
  return isCalendarYear(period) ? ['2000'] : [`${LONGEST_RANGE_IN_A_YEAR} 2026`];
}

export function nameInSentence(period: ShownPeriod) {
  if (isCalendarMonth(period)) return ` in ${format(parseISO(period.start), 'MMMM')}`;
  return isCalendarYear(period) ? ` in ${period.name}` : `, ${period.name}`;
}
