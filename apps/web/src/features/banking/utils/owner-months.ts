import {addMonths, format, getDaysInMonth, parseISO} from 'date-fns';

import {daysAfter, rangeLabel} from '@/utils/day-labels';

const MONTHS_TO_CHOOSE = 12;

function startIn(month: Date, startDay: number) {
  const day = Math.min(startDay, getDaysInMonth(month));
  return format(new Date(month.getFullYear(), month.getMonth(), day), 'yyyy-MM-dd');
}

export const monthsAfter = (start: string, months: number, startDay: number) =>
  startIn(addMonths(parseISO(start.slice(0, 7)), months), startDay);

export function ownerMonthStart(date: string, startDay: number) {
  const thisMonth = monthsAfter(date, 0, startDay);
  return date >= thisMonth ? thisMonth : monthsAfter(date, -1, startDay);
}

export function ownerMonthStarts(today: string, startDay: number) {
  const first = ownerMonthStart(today, startDay);
  return Array.from({length: MONTHS_TO_CHOOSE}, (_, back) => monthsAfter(first, -back, startDay));
}

export function monthName(start: string, today: string) {
  const date = parseISO(start);
  return format(date, start.slice(0, 4) === today.slice(0, 4) ? 'MMMM' : 'MMMM yyyy');
}

export const longestRange = (monthStarts: string[]) =>
  monthStarts
    .slice(1)
    .map((start, i) => rangeLabel(start, daysAfter(monthStarts[i], -1)))
    .reduce((longest, label) => (label.length > longest.length ? label : longest));
