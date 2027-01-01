const MONEY = new Intl.NumberFormat('en', {style: 'currency', currency: 'EUR'});
const DAY = new Intl.DateTimeFormat('en-GB', {day: 'numeric', month: 'short', timeZone: 'UTC'});
const MONTH = new Intl.DateTimeFormat('en-GB', {month: 'long', year: 'numeric', timeZone: 'UTC'});
const MONTH_NAME = new Intl.DateTimeFormat('en-GB', {month: 'long', timeZone: 'UTC'});
const SHORT_MONTH = new Intl.DateTimeFormat('en', {month: 'short', timeZone: 'UTC'});

export const centsInEuros = (cents: number) => MONEY.format(cents / 100);
export const dayInWords = (day: string) => DAY.format(new Date(day));
export const monthInWords = (month: string) => MONTH.format(new Date(month));
export const monthName = (month: string) => MONTH_NAME.format(new Date(month));
export function monthDates(month: string) {
  const [year, index] = month.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year!, index!, 0)).getUTCDate();
  return `1 to ${lastDay} ${monthInWords(month)}`;
}
export const shortMonth = (month: string) => SHORT_MONTH.format(new Date(month));
