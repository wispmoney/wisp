import {daysAfter} from './calendar-days';

const FIRST_DAYS = 7;

function startsMonth(date: string, startDay: number) {
  const day = Number(date.slice(8));
  return day === startDay || (day < startDay && daysAfter(date, 1).endsWith('-01'));
}

export const isInFirstDays = (today: string, startDay: number) =>
  Array.from({length: FIRST_DAYS}, (_, ago) => daysAfter(today, -ago)).some((date) =>
    startsMonth(date, startDay),
  );
