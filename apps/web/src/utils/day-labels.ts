import {addDays, eachDayOfInterval, format, isToday, parseISO} from 'date-fns';

export const daysAfter = (date: string, days: number) =>
  format(addDays(parseISO(date), days), 'yyyy-MM-dd');

export const daysBetween = (from: string, to: string) =>
  eachDayOfInterval({start: parseISO(from), end: parseISO(to)}).map((day) =>
    format(day, 'yyyy-MM-dd'),
  );

export const FOUR_DIGIT_YEAR = 'Enter a year with 4 digits.';
export const hasFourDigitYear = (date: string) => /^\d{4}-/.test(date);

export const dayLabel = (date: string) => format(parseISO(date), 'd MMM');

export const datedDayLabel = (date: string) => format(parseISO(date), 'd MMM yyyy');

export const dayLabelSeenFrom = (date: string, today: string) =>
  date.slice(0, 4) === today.slice(0, 4) ? dayLabel(date) : datedDayLabel(date);

export const longDayLabel = (date: string) => format(parseISO(date), 'd MMMM');

export const momentLabel = (time: number) => format(time, isToday(time) ? 'HH:mm' : 'd MMM, HH:mm');

export function rangeLabel(from: string, to: string) {
  const start = parseISO(from);
  const end = parseISO(to);
  if (from === to) return format(end, 'd MMM');
  if (format(start, 'yyyy-MM') === format(end, 'yyyy-MM'))
    return `${format(start, 'd')} – ${format(end, 'd MMM')}`;
  return `${format(start, 'd MMM')} – ${format(end, 'd MMM')}`;
}

export function datedRangeLabel(from: string, to: string, today: string) {
  const year = today.slice(0, 4);
  const ends = to.slice(0, 4);
  if (from.slice(0, 4) !== ends) return `${datedDayLabel(from)} – ${datedDayLabel(to)}`;
  return ends === year ? rangeLabel(from, to) : `${rangeLabel(from, to)} ${ends}`;
}

export const wrappedRangeLabel = (from: string, to: string, today: string) =>
  datedRangeLabel(from, to, today)
    .replace(/ /g, '\u00a0')
    .replace(/(?<=\w{3}\u00a0–)\u00a0/, ' ');
