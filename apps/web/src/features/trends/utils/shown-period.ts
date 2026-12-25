import {
  type PeriodInterval,
  type ReportPeriodQuery,
  SPENDING_COMPARISONS,
  type SpendingComparison,
} from '@wisp/contracts';
import {format, parseISO} from 'date-fns';

import {
  type DayRange,
  neighbour,
  periodAround,
  rangeProblem,
} from '@/features/banking/utils/report-period';
import {datedRangeLabel} from '@/utils/day-labels';
import {monthDates} from '@/utils/month';

import type {TrendsSearch} from '../types/trends-search';
import type {CalendarPeriod} from './spending-period';

export type ShownPeriod = {
  query: ReportPeriodQuery;
  interval: PeriodInterval;
  start: string;
  end: string;
  name: string;
  isRunning: boolean;
};

type Calendar = {today: string; startDay: number};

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
  {interval = 'month', period, to}: Pick<TrendsSearch, 'interval' | 'period' | 'to'>,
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

export const periodSearch = ({
  interval,
  period,
  to,
}: ReportPeriodQuery): Pick<TrendsSearch, 'interval' | 'period' | 'to'> => ({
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

export function trendsPeriod(search: TrendsSearch, {today, startDay}: Calendar) {
  if (search.tab !== 'cash' || !search.period?.endsWith('-01'))
    return {period: shownPeriod(search, {today, startDay}), startDay};
  const calendar = {today, startDay: 1};
  const period = shownPeriod(search, calendar);
  const at = calendarPeriodOf(period);
  return {period: at === null ? period : shownPeriod(calendarSearch(at), calendar), startDay: 1};
}

export function shortName(period: ShownPeriod) {
  return isCalendarMonth(period) ? format(parseISO(period.start), 'MMM yyyy') : period.name;
}

export function comparisonsOf({interval}: ShownPeriod): readonly SpendingComparison[] {
  if (interval === 'custom') return ['previous'];
  return SPENDING_COMPARISONS.filter(
    (value) => value !== 'lastYear' || interval === 'month' || interval === 'quarter',
  );
}

export function comparisonOf(compare: TrendsSearch['compare'], period: ShownPeriod) {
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

export function comparedName(period: ShownPeriod, value: SpendingComparison, calendar: Calendar) {
  if (value === 'usual') return 'usual';
  const inYear = period.interval === 'quarter' ? 4 : 12;
  const steps = value === 'previous' ? 1 : inYear;
  let earlier = period;
  for (let step = 0; step < steps; step++) earlier = besidePeriod(earlier, -1, calendar);
  return value === 'previous' && isCalendarMonth(earlier)
    ? format(parseISO(earlier.start), 'MMMM')
    : earlier.name;
}

export function longestNames(
  period: ShownPeriod,
  nameOf: (period: ShownPeriod) => string,
  today: string,
) {
  if (isCalendarMonth(period))
    return Array.from({length: 12}, (_, month) => {
      const from = format(new Date(Number(period.start.slice(0, 4)), month, 1), 'yyyy-MM-dd');
      return nameOf(shown('month', {from, to: from}, today));
    });
  return isCalendarYear(period) ? ['2000'] : ['28 Sep – 28 Sep 2026'];
}

export function nameInSentence(period: ShownPeriod) {
  if (isCalendarMonth(period)) return ` in ${format(parseISO(period.start), 'MMMM')}`;
  return isCalendarYear(period) ? ` in ${period.name}` : `, ${period.name}`;
}
