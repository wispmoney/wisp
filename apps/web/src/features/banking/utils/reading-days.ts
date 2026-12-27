import {type FigureText, longestOf, smallCents} from '@/utils/figure-text';

export type ReadingDay = {
  date: string;
  from?: string;
  known: boolean;
  through: number | null;
  only: number | null;
  compared: number | null;
  lacksRate?: boolean;
  carriedOn?: boolean;
  isRunning?: boolean;
};

export type Comparison = 'compared' | 'missing-days' | 'too-little-history' | 'unknown';

export type ReadingDays<Day extends ReadingDay = ReadingDay> = {
  days: Day[];
  counted: Day | null;
  comparison: Comparison;
};

export const indexOfDay = (days: Pick<ReadingDay, 'from' | 'date'>[], day: string | undefined) =>
  day === undefined ? -1 : days.findIndex(({from, date}) => (from ?? date) <= day && day <= date);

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
