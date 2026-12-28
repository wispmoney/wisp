import type {RecurringPaidSince, RecurringSeries} from '@wisp/contracts';

import {unlessHidden} from '@/utils/hidden-amounts';
import {formatMoney, toCents} from '@/utils/money';

import {paymentsLabel, shortDay} from './words';

export const paidSince = ({cancellation}: RecurringSeries): RecurringPaidSince[] =>
  cancellation?.paidSince ?? [];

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
    ({date, amount}) =>
      unlessHidden(`${formatMoney(amount, series.currency)} on `, '') + shortDay(date, today),
  );
  const last = paid.pop()!;
  const listed = paid.length > 0 ? `${paid.join(', ')} and ${last}` : last;
  return `${cancelledOn} Since then you paid ${unlessHidden('', 'on ')}${listed}.`;
}
