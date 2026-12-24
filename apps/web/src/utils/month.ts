import {addMonths, endOfMonth, format, parse} from 'date-fns';

export const MONTH_PATTERN = /^(19|20)\d{2}-(0[1-9]|1[0-2])$/;

export function parseCalendarDate(value: string) {
  return parse(value, 'yyyy-MM-dd', new Date());
}

function parseMonth(month: string) {
  return parse(month, 'yyyy-MM', new Date());
}

export function formatMonth(month: string, pattern = 'MMMM yyyy') {
  return format(parseMonth(month), pattern);
}

export function currentMonth(now = new Date()) {
  return format(now, 'yyyy-MM');
}

export function localDate(now = new Date()) {
  return format(now, 'yyyy-MM-dd');
}

export function shiftMonth(month: string, months: number) {
  return format(addMonths(parseMonth(month), months), 'yyyy-MM');
}

export function monthDates(month: string) {
  return {from: `${month}-01`, to: format(endOfMonth(parseMonth(month)), 'yyyy-MM-dd')};
}
