import {format, isSameYear} from 'date-fns';

/** A moment in Settings: the year only when it isn't this one, as in "28 Nov, 16:11". */
export const formatMoment = (value: string | Date) => {
  const date = new Date(value);
  return format(date, isSameYear(date, new Date()) ? 'd MMM, HH:mm' : 'd MMM yyyy, HH:mm');
};

/** A day in Settings: the year only when it isn't this one, as in "3 Dec". */
export const formatDay = (value: string | Date) => {
  const date = new Date(value);
  return format(date, isSameYear(date, new Date()) ? 'd MMM' : 'd MMM yyyy');
};
