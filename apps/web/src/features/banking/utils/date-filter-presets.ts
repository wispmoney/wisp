import {
  endOfMonth,
  endOfWeek,
  endOfYear,
  format,
  parseISO,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subDays,
  subMonths,
  subWeeks,
  subYears,
} from 'date-fns';

type DateFilterRange = {from: string; to: string};

export type DateFilterPreset = {
  label: string;
  getRange: (today: string) => DateFilterRange;
};

const MONDAY = {weekStartsOn: 1} as const;

export const toDay = (date: Date) => format(date, 'yyyy-MM-dd');

const preset = (
  label: string,
  range: (today: Date) => {from: Date; to: Date},
): DateFilterPreset => ({
  label,
  getRange: (today) => {
    const {from, to} = range(parseISO(today));
    return {from: toDay(from), to: toDay(to)};
  },
});

export const DATE_FILTER_PRESETS: DateFilterPreset[] = [
  preset('This week', (today) => ({from: startOfWeek(today, MONDAY), to: today})),
  preset('Last week', (today) => {
    const lastWeek = subWeeks(today, 1);
    return {from: startOfWeek(lastWeek, MONDAY), to: endOfWeek(lastWeek, MONDAY)};
  }),
  preset('This month', (today) => ({from: startOfMonth(today), to: today})),
  preset('Last month', (today) => {
    const lastMonth = subMonths(today, 1);
    return {from: startOfMonth(lastMonth), to: endOfMonth(lastMonth)};
  }),
  preset('Last 30 days', (today) => ({from: subDays(today, 29), to: today})),
  preset('This year', (today) => ({from: startOfYear(today), to: today})),
  preset('Last year', (today) => {
    const lastYear = subYears(today, 1);
    return {from: startOfYear(lastYear), to: endOfYear(lastYear)};
  }),
  preset('Last 365 days', (today) => ({from: subDays(today, 364), to: today})),
];

export const coversSameDays = (
  range: Partial<DateFilterRange> | undefined,
  candidate: DateFilterRange,
) => range?.from === candidate.from && range.to === candidate.to;

export const findDateFilterPreset = (range: Partial<DateFilterRange> | undefined, today: string) =>
  DATE_FILTER_PRESETS.find((candidate) => coversSameDays(range, candidate.getRange(today)));

export const DATE_FILTER_HISTORY_YEARS = 10;
