export type ReadingDay = {
  date: string;
  from?: string;
  known: boolean;
  through: number | null;
  only: number | null;
  hasNothing?: boolean;
  compared: number | null;
  lacksRate?: boolean;
};

export type Comparison = 'compared' | 'missing-days' | 'too-little-history' | 'unknown';

export type ReadingDays<Day extends ReadingDay = ReadingDay> = {
  days: Day[];
  counted: Day | null;
  comparison: Comparison;
};

export const indexOfDay = (days: Pick<ReadingDay, 'from' | 'date'>[], day: string | undefined) =>
  day === undefined ? -1 : days.findIndex(({from, date}) => (from ?? date) <= day && day <= date);
