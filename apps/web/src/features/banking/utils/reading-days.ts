import {daysBetween} from '@/utils/calendar-days';
import {type FigureText, longestOf, smallCents} from '@/utils/figure-text';

export type ReadingDay = {
  date: string;
  from?: string;
  known: boolean;
  through: number | null;
  only: number | null;
  hasNothing?: boolean;
  compared: number | null;
  lacksRate?: boolean;
  unknownAccounts?: string;
  carriedFrom?: string;
  isRunning?: boolean;
};

export const sampleDay = (date: string, more: Partial<ReadingDay> = {}): ReadingDay => ({
  date,
  known: true,
  through: 0,
  only: null,
  compared: null,
  ...more,
});

export const changesOf = (days: Pick<ReadingDay, 'date' | 'through' | 'unknownAccounts'>[]) =>
  new Map(
    days.flatMap(({date, through, unknownAccounts}, i) => {
      const before = days[i - 1];
      const isReal =
        through !== null &&
        before !== undefined &&
        before.through !== null &&
        before.unknownAccounts === unknownAccounts;
      return isReal ? [[date, through - before.through!] as const] : [];
    }),
  );

export type Comparison = 'compared' | 'missing-days' | 'too-little-history' | 'unknown';

export type AxisDay = Pick<ReadingDay, 'date' | 'compared'>;

export type ReadingDays<Day extends ReadingDay = ReadingDay> = {
  days: Day[];
  axis?: AxisDay[];
  counted: Day | null;
  comparison: Comparison;
};

export const indexOfDay = (days: Pick<ReadingDay, 'from' | 'date'>[], day: string | undefined) =>
  day === undefined ? -1 : days.findIndex(({from, date}) => (from ?? date) <= day && day <= date);

export function lastCoveredPeriod(
  days: readonly ReadingDay[],
  day: ReadingDay,
  startOf: (date: string) => string,
): ReadingDay {
  const {carriedFrom} = day;
  if (!carriedFrom) return day;
  const covered = days.find(({from, date}) => (from ?? date) <= carriedFrom && carriedFrom <= date);
  return {
    ...(covered ?? {...day, from: startOf(carriedFrom), isRunning: false}),
    date: carriedFrom,
  };
}

export const lastCovered = <Day extends ReadingDay>(days: readonly Day[]): Day | undefined =>
  days.filter(({carriedFrom}) => !carriedFrom).pop();

export const comingDays = ({days, axis = []}: Pick<ReadingDays, 'days' | 'axis'>) =>
  axis.slice(days.length);

export const coveredPoints = (days: readonly ReadingDay[]) =>
  days.filter(({known, carriedFrom}) => known && !carriedFrom);

export function placesOf(
  days: readonly Pick<ReadingDay, 'date' | 'carriedFrom'>[],
  startOf: (date: string) => string,
) {
  let periods = -1;
  return days.map(({date, carriedFrom}, index) => {
    const next = days[index + 1];
    const [start, rest] = [startOf(date), next && startOf(next.date)];
    const isSplit = index > 0 && !carriedFrom && next?.carriedFrom && start === rest;
    if (!isSplit) return ++periods;
    return periods + daysBetween(start, date).length / daysBetween(start, next.date).length;
  });
}

export function longestFigure(
  currency: string | null,
  days: Pick<ReadingDay, 'through'>[],
): FigureText {
  return longestOf(
    days.flatMap(({through}) =>
      through === null || !currency ? [] : [smallCents(through / 100, currency)],
    ),
  );
}
