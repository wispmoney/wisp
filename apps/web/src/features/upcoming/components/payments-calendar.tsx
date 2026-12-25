import type {RecurringSeriesDirection} from '@wisp/contracts';
import {useMemo} from 'react';

import type {FittingTexts} from '@/components/core/fitting-text';
import {PaymentCalendar, type PaymentDay} from '@/components/core/payment-calendar';
import {SeriesMark} from '@/features/banking/components/merchant-mark';
import {type MonthItem, itemAmount} from '@/features/banking/utils/recurring-month';
import {formatMoney, formatWholeMoney} from '@/utils/money';

import {type Schedule, groupBy, sumCents} from '../utils/schedule';
import {paymentsLabel} from '../utils/words';

const compactMoney = (cents: number, currency: string) =>
  new Intl.NumberFormat(undefined, {
    style: 'currency',
    currency,
    notation: 'compact',
    maximumFractionDigits: 1,
  }).format(cents / 100);

function dayAmount(items: MonthItem[], currency: string | null): FittingTexts | undefined {
  const counted = items.filter(({cents}) => cents !== null);
  if (counted.length === 0)
    return items.length === 1 ? [{text: itemAmount(items[0], currency)}] : undefined;
  const cents = sumCents(counted);
  return [
    {text: formatMoney(cents / 100, currency)},
    {text: formatWholeMoney(cents / 100, currency)},
    ...(currency ? [{text: compactMoney(cents, currency)}] : []),
  ];
}

function dayOf(items: MonthItem[], currency: string | null): PaymentDay {
  const amount = dayAmount(items, currency);
  const isLate = items.some(({kind}) => kind === 'late');
  const uncounted = items.filter(({cents}) => cents === null).length;
  return {
    marks: items.map(({id, series}) => <SeriesMark key={id} series={series} size='cell' />),
    amount,
    isLate,
    spoken: [
      paymentsLabel(items.length),
      amount?.[0].text,
      uncounted > 0 && `${uncounted} not counted yet`,
      isLate && 'late',
    ]
      .filter(Boolean)
      .join(', '),
  };
}

export function PaymentsCalendar({
  schedule,
  direction,
  currency,
  ...props
}: {
  schedule: Schedule | undefined;
  direction: RecurringSeriesDirection;
  currency: string | null;
} & Omit<Parameters<typeof PaymentCalendar>[0], 'label' | 'payments'>) {
  const payments = useMemo(() => {
    if (!schedule) return new Map<string, PaymentDay>();
    const {late, waiting, coming} = schedule[direction];
    const days = groupBy([...late, ...waiting, ...coming], ({date}) => date);
    return new Map([...days].map(([date, items]) => [date, dayOf(items, currency)]));
  }, [schedule, direction, currency]);
  return <PaymentCalendar label='Payment days' payments={payments} {...props} />;
}
