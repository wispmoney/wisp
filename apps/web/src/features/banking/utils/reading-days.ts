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
  carriedOn?: boolean;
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
