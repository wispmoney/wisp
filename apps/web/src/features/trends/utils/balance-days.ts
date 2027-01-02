import {
  type BalanceTrendInterval,
  MAX_RANGE_PERIODS,
  type SpendingComparison,
} from '@wisp/contracts';
import {differenceInCalendarWeeks, format, parseISO, subYears} from 'date-fns';

import type {ReadingDay, ReadingDays} from '@/features/banking/utils/reading-days';
import {daysIn, periodAround} from '@/features/banking/utils/report-period';
import {
  type Calendar,
  type ShownPeriod,
  comparedPeriod,
} from '@/features/banking/utils/shown-period';
import {datedRangeLabel, daysAfter, daysBetween} from '@/utils/day-labels';

import type {KnownBalances} from './known-balances';

export type PointInterval = Extract<BalanceTrendInterval, 'day' | 'week' | 'month'>;

export function balanceInterval({interval, start, end}: ShownPeriod): PointInterval {
  if (interval === 'year') return 'month';
  if (daysIn({from: start, to: end}) <= MAX_RANGE_PERIODS.day) return 'day';
  const weeks = differenceInCalendarWeeks(parseISO(end), parseISO(start), {weekStartsOn: 1}) + 1;
  return weeks <= MAX_RANGE_PERIODS.week ? 'week' : 'month';
}

function lastDrawnDay(
  {scope}: KnownBalances,
  {end}: Pick<ShownPeriod, 'end'>,
  latest: string,
  today: string,
) {
  const {bankAccountIds, outOfDate, heldBackBy} = scope;
  const isCoveredLater = heldBackBy.length < bankAccountIds.length - outOfDate.length;
  const ended = end < today ? end : daysAfter(today, -1);
  return isCoveredLater || ended < latest ? latest : ended;
}

function pointsAfter(
  last: string,
  end: string,
  interval: KnownBalances['interval'],
  startDay: number,
) {
  if (interval === 'day') return daysBetween(daysAfter(last, 1), end);
  if (last === end) return [];
  const points: string[] = [];
  const endAfter = (date: string) => periodAround(interval, daysAfter(date, 1), startDay).to;
  let to = endAfter(periodAround(interval, last, startDay).to);
  while (to < end) {
    points.push(to);
    to = endAfter(to);
  }
  return [...points, end];
}

export function balanceDays(
  known: KnownBalances,
  period: Pick<ShownPeriod, 'start' | 'end'>,
  {comparedOn, today, startDay}: {comparedOn: (day: string) => number | null} & Calendar,
): Pick<ReadingDays, 'days' | 'axis' | 'counted'> {
  const {latest} = known;
  if (!latest) return {days: [], counted: null};
  const pointOn = (date: string, from?: string): ReadingDay => {
    const on = known.days.find((day) => day.date === date);
    const cents = on?.cents ?? null;
    return {
      date,
      from,
      known: cents !== null,
      through: cents,
      only: null,
      compared: cents === null ? null : comparedOn(date),
      lacksRate: on?.lacksRate ?? false,
    };
  };
  const days =
    known.interval === 'day'
      ? daysBetween(period.start, lastDrawnDay(known, period, latest.date, today)).map((date) =>
          pointOn(date),
        )
      : known.days.map(({from, date}) => pointOn(date, from));
  const last = days[days.length - 1];
  const axis =
    last && period.end >= today
      ? [
          ...days.map(({date}) => date),
          ...pointsAfter(last.date, period.end, known.interval, startDay),
        ].map((date) => ({date, compared: null}))
      : undefined;
  return {days, axis, counted: days.find(({date}) => date === latest.date) ?? null};
}

export function earlierBalanceDays(
  period: ShownPeriod,
  through: string,
  calendar: Calendar,
): {previous: string; lastYear?: string} {
  const previous = daysAfter(period.start, -1);
  const isWholeOne =
    through === period.end && (period.interval === 'month' || period.interval === 'quarter');
  const lastYear = isWholeOne
    ? comparedPeriod(period, 'lastYear', calendar).end
    : format(subYears(parseISO(through), 1), 'yyyy-MM-dd');
  return {previous, lastYear: lastYear === previous ? undefined : lastYear};
}

const NAMES = {previous: 'End of previous period', lastYear: 'Same period last year'} as const;

export const balanceChoices = (period: ShownPeriod, through: string, calendar: Calendar) => {
  const days = earlierBalanceDays(period, through, calendar);
  return (['previous', 'lastYear'] as const)
    .filter((value) => days[value] !== undefined)
    .map((value) => ({value, label: NAMES[value]}));
};

export function balanceAgainst(
  period: ShownPeriod,
  through: string,
  compare: SpendingComparison | undefined,
  calendar: Calendar,
) {
  const {previous, lastYear} = earlierBalanceDays(period, through, calendar);
  const isYearBefore = compare === 'lastYear' && lastYear !== undefined;
  const day = isYearBefore ? lastYear : previous;
  const name = datedRangeLabel(day, day, through);
  return {value: isYearBefore ? 'lastYear' : 'previous', day, name, title: name} as const;
}
