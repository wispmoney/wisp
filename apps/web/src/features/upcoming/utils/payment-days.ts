import {daysAfter, daysBetween} from '@/utils/day-labels';
import {readRowCounts, rememberRowCounts} from '@/utils/remembered-counts';

import {windowOf} from './window';

const PAGE = 'upcoming';
const SPAN = 50;

export type PaymentDays = {late: string[]; due: string[]; knownTo: string};

const numberOf = (date: string) => Number(date.replace(/-/g, ''));
const dateOf = (number: number) => String(number).replace(/^(\d{4})(\d{2})(\d{2})$/, '$1-$2-$3');

const maskOf = (dates: readonly string[], start: string) =>
  Array.from({length: SPAN}, (_, index) => index)
    .filter((index) => dates.includes(daysAfter(start, index)))
    .reduce((mask, index) => mask + 2 ** index, 0);
const datesOf = (mask: number, start: string) =>
  Array.from({length: SPAN}, (_, index) => index)
    .filter((index) => Math.floor(mask / 2 ** index) % 2 === 1)
    .map((index) => daysAfter(start, index));

export function rememberedPaymentDays(today: string): PaymentDays | undefined {
  const {seenOn, before, ahead, knownTo} = readRowCounts(PAGE, {
    seenOn: 0,
    before: 0,
    ahead: 0,
    knownTo: 0,
  });
  if (seenOn === 0 || knownTo === 0) return undefined;
  const seen = dateOf(seenOn);
  if (seen > today || daysAfter(seen, SPAN - 30) < today) return undefined;
  const late = datesOf(before, daysAfter(seen, -SPAN));
  return {late, due: [...late, ...datesOf(ahead, seen)], knownTo: dateOf(knownTo)};
}

export function mayHavePayments({due, knownTo}: PaymentDays, today: string) {
  const {to} = windowOf(today);
  return knownTo < to ? [...due, ...daysBetween(daysAfter(knownTo, 1), to)] : due;
}

export const rememberPaymentDays = ({due, knownTo}: PaymentDays, today: string) =>
  rememberRowCounts(PAGE, {
    seenOn: numberOf(today),
    before: maskOf(due, daysAfter(today, -SPAN)),
    ahead: maskOf(due, today),
    knownTo: numberOf(knownTo),
  });
