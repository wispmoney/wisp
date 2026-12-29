import {daysAfter, daysBetween, weekday} from '@/utils/calendar-days';

export type CalendarRows = {late: readonly string[]; high?: readonly string[]};

export const DAYS_IN_WEEK = 7;
const LEAST_REM_FOR_AMOUNTS = 2.2;

const mondayOf = (day: string) => daysAfter(day, -weekday(day));
const weekFrom = (monday: string) => daysBetween(monday, daysAfter(monday, DAYS_IN_WEEK - 1));

export function calendarWeeks({
  rows,
  to,
  today,
  isWide,
}: {
  rows: CalendarRows;
  to: string;
  today: string;
  isWide: boolean;
}) {
  const thisWeek = mondayOf(today);
  const mondays = daysBetween(thisWeek, to).filter((day) => weekday(day) === 0);
  const lateWeeks = rows.late.map(mondayOf).filter((monday) => monday < thisWeek);
  const earlier = isWide ? [...new Set(lateWeeks)].sort() : [];
  const weeks = [...earlier, ...mondays].map(weekFrom);
  const lowWeeks = weeks.filter(
    (week, index) =>
      (index === 0 || index === weeks.length - 1) &&
      rows.high &&
      !week.some((day) => rows.high!.includes(day)),
  );
  return {weeks, lowWeeks};
}

export const amountsHaveRoom = (dayWidth: number, isWide: boolean) =>
  isWide ||
  dayWidth / parseFloat(getComputedStyle(document.documentElement).fontSize) >=
    LEAST_REM_FOR_AMOUNTS;

export const weekHeight = (isLow: boolean, hasRoom: boolean) => {
  if (isLow) return 'var(--spacing-day-low)';
  return hasRoom ? 'var(--spacing-day-full)' : 'var(--spacing-day)';
};
