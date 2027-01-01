const MONEY = new Intl.NumberFormat('en', {style: 'currency', currency: 'EUR'});
const inWords = (format: Intl.DateTimeFormatOptions) => {
  const words = new Intl.DateTimeFormat('en-GB', {...format, timeZone: 'UTC'});
  return (day: string) => words.format(new Date(day));
};

export const centsInEuros = (cents: number) => MONEY.format(cents / 100);
export const dayInWords = inWords({day: 'numeric', month: 'short'});
export const wholeDayInWords = inWords({day: 'numeric', month: 'long'});
export const weekdayInWords = inWords({weekday: 'long'});
export const shortWeekday = inWords({weekday: 'short'});
export const monthName = inWords({month: 'long'});
