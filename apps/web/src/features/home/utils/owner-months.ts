import {addMonths, format, getDaysInMonth, parseISO} from 'date-fns';

const MONTHS_TO_CHOOSE = 12;

function startIn(month: Date, startDay: number) {
  const day = Math.min(startDay, getDaysInMonth(month));
  return new Date(month.getFullYear(), month.getMonth(), day);
}

export function ownerMonthStarts(today: string, startDay: number) {
  const date = parseISO(today);
  const thisMonth = startIn(date, startDay);
  const first = date >= thisMonth ? thisMonth : startIn(addMonths(date, -1), startDay);
  return Array.from({length: MONTHS_TO_CHOOSE}, (_, back) =>
    format(startIn(addMonths(first, -back), startDay), 'yyyy-MM-dd'),
  );
}

export function monthName(start: string, today: string) {
  const date = parseISO(start);
  return format(date, start.slice(0, 4) === today.slice(0, 4) ? 'MMMM' : 'MMMM yyyy');
}
