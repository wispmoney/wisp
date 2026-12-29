import {addMonths, format, getDaysInMonth, parseISO} from 'date-fns';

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

export function monthName(start: string, today: string) {
  const date = parseISO(start);
  return format(date, start.slice(0, 4) === today.slice(0, 4) ? 'MMMM' : 'MMMM yyyy');
}
