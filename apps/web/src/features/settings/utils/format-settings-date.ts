import {format, isSameYear} from 'date-fns';

export const formatMoment = (value: string | Date) => {
  const date = new Date(value);
  return format(date, isSameYear(date, new Date()) ? 'd MMM, HH:mm' : 'd MMM yyyy, HH:mm');
};

export const formatDay = (value: string | Date) => {
  const date = new Date(value);
  return format(date, isSameYear(date, new Date()) ? 'd MMM' : 'd MMM yyyy');
};
