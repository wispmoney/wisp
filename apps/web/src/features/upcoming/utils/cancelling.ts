import type {RecurringPaidSince, RecurringSeries} from '@wisp/contracts';

import {formatMoney, toCents} from '@/utils/money';

import {paymentsLabel, shortDay} from './words';

export type Cancelling = {
  kind: 'cancelled';
  key: string;
  name: string;
  on: string | null;
  before: string | null;
};

const change = ({key, name, cancellation}: RecurringSeries, on: string | null): Cancelling => ({
  kind: 'cancelled',
  key,
  name,
  on,
  before: cancellation?.on ?? null,
});

export const paidSince = ({cancellation}: RecurringSeries): RecurringPaidSince[] =>
  cancellation?.paidSince ?? [];

export const cancelled = (series: RecurringSeries, today: string) =>
  change(
    series,
    paidSince(series).reduce((latest, {date}) => (date > latest ? date : latest), today),
  );

export const goesOn = (series: RecurringSeries) => change(series, null);

const total = (payments: RecurringPaidSince[]) =>
  payments.reduce((cents, {amount}) => cents + toCents(amount), 0) / 100;

export const paidSinceAmount = (series: RecurringSeries) =>
  formatMoney(total(paidSince(series)), series.currency);

export function paidSinceDetail(series: RecurringSeries, today: string) {
  const payments = paidSince(series);
  const day = shortDay(payments[payments.length - 1].date, today);
  return payments.length === 1 ? `Paid ${day}` : `${paymentsLabel(payments.length)}, latest ${day}`;
}

export function paidSinceSentence(series: RecurringSeries, today: string) {
  const payments = paidSince(series);
  const cancelledOn = `You cancelled this on ${shortDay(series.cancellation!.on, today)}.`;
  const paid = payments.map(
    ({date, amount}) => `${formatMoney(amount, series.currency)} on ${shortDay(date, today)}`,
  );
  const last = paid.pop()!;
  const listed = paid.length > 0 ? `${paid.join(', ')} and ${last}` : last;
  return `${cancelledOn} Since then you paid ${listed}.`;
}
