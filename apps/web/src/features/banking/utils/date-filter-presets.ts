import {
  endOfMonth,
  endOfWeek,
  endOfYear,
  startOfDay,
  startOfMonth,
  startOfWeek,
  startOfYear,
  subDays,
  subMonths,
  subWeeks,
  subYears,
} from 'date-fns';

export type DateFilterRange = {from: Date; to: Date};

export type DateFilterPreset = {
  label: string;
  getRange: (today: Date) => DateFilterRange;
};

const MONDAY = {weekStartsOn: 1} as const;

// Ranges use midnight dates, matching what the calendar produces for a picked day. Two can cover the same days (This
// week and This month on a Monday the 1st); the first listed names the range.
export const DATE_FILTER_PRESETS: DateFilterPreset[] = [
  {label: 'This week', getRange: (today) => ({from: startOfWeek(today, MONDAY), to: today})},
  {
    label: 'Last week',
    getRange: (today) => {
      const lastWeek = subWeeks(today, 1);
      return {from: startOfWeek(lastWeek, MONDAY), to: startOfDay(endOfWeek(lastWeek, MONDAY))};
    },
  },
  {label: 'This month', getRange: (today) => ({from: startOfMonth(today), to: today})},
  {
    label: 'Last month',
    getRange: (today) => {
      const lastMonth = subMonths(today, 1);
      return {from: startOfMonth(lastMonth), to: startOfDay(endOfMonth(lastMonth))};
    },
  },
  {label: 'Last 30 days', getRange: (today) => ({from: subDays(today, 29), to: today})},
  {label: 'This year', getRange: (today) => ({from: startOfYear(today), to: today})},
  {
    label: 'Last year',
    getRange: (today) => {
      const lastYear = subYears(today, 1);
      return {from: startOfYear(lastYear), to: startOfDay(endOfYear(lastYear))};
    },
  },
  {label: 'Last 365 days', getRange: (today) => ({from: subDays(today, 364), to: today})},
];

/** The ready-made range that covers exactly these days, if any. */
export function findDateFilterPreset(
  range: {from?: Date; to?: Date} | undefined,
  today: Date,
): DateFilterPreset | undefined {
  return DATE_FILTER_PRESETS.find((preset) => coversSameDays(range, preset.getRange(today)));
}

export function coversSameDays(
  range: {from?: Date; to?: Date} | undefined,
  candidate: DateFilterRange,
): boolean {
  if (!range?.from || !range.to) return false;
  return (
    startOfDay(range.from).getTime() === candidate.from.getTime() &&
    startOfDay(range.to).getTime() === candidate.to.getTime()
  );
}

export const DATE_FILTER_HISTORY_YEARS = 10;
