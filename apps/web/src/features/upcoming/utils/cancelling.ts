import type {RecurringPaidSince, RecurringSeries} from '@wisp/contracts';

import {toCents} from '@/utils/cents';
import {dayLabelSeenFrom} from '@/utils/day-labels';
import {unlessHidden} from '@/utils/hidden-amounts';
import {formatMoney} from '@/utils/money';

import {paymentsLabel} from './words';

export const paidSince = ({cancellation}: RecurringSeries): RecurringPaidSince[] =>
  cancellation?.paidSince ?? [];

const total = (payments: RecurringPaidSince[]) =>
  payments.reduce((cents, {amount}) => cents + toCents(amount), 0) / 100;

export const paidSinceAmount = (series: RecurringSeries) =>
  formatMoney(total(paidSince(series)), series.currency);

export function paidSinceDetail(series: RecurringSeries, today: string) {
  const payments = paidSince(series);
  const latest = payments[payments.length - 1];
  if (!latest) return '';
  const day = dayLabelSeenFrom(latest.date, today);
  return payments.length === 1 ? `Paid ${day}` : `${paymentsLabel(payments.length)}, latest ${day}`;
}

export function paidSinceSentence(series: RecurringSeries, today: string) {
  const payments = paidSince(series);
  const cancelledOn = `You cancelled this on ${dayLabelSeenFrom(series.cancellation!.on, today)}.`;
  const paid = payments.map(
    ({date, amount}) =>
      unlessHidden(`${formatMoney(amount, series.currency)} on `, '') +
      dayLabelSeenFrom(date, today),
  );
  const last = paid.pop()!;
  const listed = paid.length > 0 ? `${paid.join(', ')} and ${last}` : last;
  return `${cancelledOn} Since then you paid ${unlessHidden('', 'on ')}${listed}.`;
}
