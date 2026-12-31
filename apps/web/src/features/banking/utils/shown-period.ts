import {
  type PeriodInterval,
  type ReportPeriodQuery,
  SPENDING_COMPARISONS,
  type SpendingComparison,
} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

import {datedRangeLabel, dayLabel, daysAfter} from '@/utils/day-labels';

import type {PeriodSearch} from '../types/report-search';
import {monthName} from './owner-months';
import {type DayRange, neighbour, periodAround, rangeProblem} from './report-period';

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

export const soFar = ({isRunning}: {isRunning?: boolean}) => (isRunning ? ' so far' : '');

export const nameUntil = (name: string, period: {isRunning: boolean}, day: string) =>
  `${name}${soFar(period)}, to ${dayLabel(day)}`;

export const totalColumn = ({isRunning}: {isRunning: boolean}) =>
  isRunning ? 'Total so far' : 'Total by then';

export function shortName(period: ShownPeriod) {
  return isCalendarMonth(period) ? format(parseISO(period.start), 'MMM yyyy') : period.name;
}

export function phoneName(period: ShownPeriod) {
  const {start, end} = period;
  const yearOf = (day: string) => Number(day.slice(0, 4));
  if (yearOf(start) === yearOf(end)) return shortName(period);
  const isUnderAYear = daysAfter(end, 1) < `${yearOf(start) + 1}${start.slice(4)}`;
  const [from, to] = isUnderAYear ? ['d MMM', 'd MMM yyyy'] : ["d MMM ''yy", "d MMM ''yy"];
  return `${format(parseISO(start), from)} – ${format(parseISO(end), to)}`;
}

function comparisonsOf({
  interval,
}: ShownPeriod): readonly [SpendingComparison, ...SpendingComparison[]] {
  if (interval === 'custom') return ['previous'];
  return interval === 'month' || interval === 'quarter'
    ? SPENDING_COMPARISONS
    : ['usual', 'previous'];
}

export function comparisonOf(compare: SpendingComparison | undefined, period: ShownPeriod) {
  const offered = comparisonsOf(period);
  return compare && offered.includes(compare) ? compare : offered[0];
}

function comparisonLabel({interval}: ShownPeriod, value: SpendingComparison) {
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
  return value === 'previous' && isCalendarMonth(earlier) ? nameWithoutYear(earlier) : earlier.name;
}

export const nameWithoutYear = (month: ShownPeriod) =>
  isCalendarMonth(month)
    ? format(parseISO(month.start), 'MMMM')
    : `${dayLabel(month.start)} – ${dayLabel(month.end)}`;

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
export const LONGEST_PHONE_RANGES = ["28 Sep '28 – 28 Sep '28", '28 Sep – 28 Sep 2028'];

export function longestNames(
  period: ShownPeriod,
  nameOf: (period: ShownPeriod) => string,
  today: string,
) {
  if (isCalendarMonth(period)) return monthNames(period, nameOf, today);
  return isCalendarYear(period) ? ['2000'] : [`${LONGEST_RANGE_IN_A_YEAR} 2026`];
}

export function datedInSentence(period: ShownPeriod, today: string) {
  if (isCalendarMonth(period)) return ` in ${monthName(period.start, today)}`;
  return isCalendarYear(period) ? ` in ${period.name}` : `, ${period.name}`;
}
