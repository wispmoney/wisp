import type {RecurringSeriesDirection} from '@wisp/contracts';
import {useMemo} from 'react';

import type {FittingTexts} from '@/components/core/fitting-text';
import {PaymentCalendar, type PaymentDay} from '@/components/core/payment-calendar';
import {SeriesMark} from '@/features/banking/components/merchant-mark';
import {type MonthItem, itemAmount} from '@/features/banking/utils/recurring-month';
import {groupBy} from '@/utils/group-by';
import {formatCompactMoney, formatMoney, formatWholeMoney} from '@/utils/money';

import {type Schedule, sumCents} from '../utils/schedule';
import {paymentsLabel} from '../utils/words';

function dayAmount(items: MonthItem[], currency: string | null): FittingTexts | undefined {
  const counted = items.filter(({cents}) => cents !== null);
  if (counted.length === 0)
    return items.length === 1 ? [{text: itemAmount(items[0], currency)}] : undefined;
  const amount = sumCents(counted) / 100;
  return [
    {text: formatMoney(amount, currency)},
    {text: formatWholeMoney(amount, currency)},
    {text: formatCompactMoney(amount, currency)},
    {text: formatCompactMoney(amount, null)},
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
} & Omit<Parameters<typeof PaymentCalendar>[0], 'label' | 'payments' | 'outside'>) {
  const payments = useMemo(() => {
    if (!schedule) return new Map<string, PaymentDay>();
    const {late, waiting, coming} = schedule[direction];
    const days = groupBy([...late, ...waiting, ...coming], ({date}) => date);
    return new Map([...days].map(([date, items]) => [date, dayOf(items, currency)]));
  }, [schedule, direction, currency]);
  return (
    <PaymentCalendar
      label='Payment days'
      payments={payments}
      outside='not in the next 30 days'
      {...props}
    />
  );
}
