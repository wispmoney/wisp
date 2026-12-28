import type {RecurringSeriesDirection} from '@wisp/contracts';
import {useMemo} from 'react';

import {PaymentCalendar, type PaymentDay} from '@/components/core/payment-calendar';
import {SeriesMark} from '@/features/banking/components/merchant-mark';
import type {MonthItem} from '@/features/banking/utils/recurring-month';
import {groupBy} from '@/utils/group-by';

import {dayAmount} from '../utils/amount-texts';
import {type Schedule, byKind, shownItems} from '../utils/schedule';
import {spokenPayments} from '../utils/words';

function dayOf(
  items: MonthItem[],
  direction: RecurringSeriesDirection,
  currency: string | null,
): PaymentDay {
  return {
    kinds: byKind(items).map(({kind, own}) => ({
      marks: own.map(({id, series}) => <SeriesMark key={id} series={series} size='cell' />),
      amount: dayAmount(own, kind, currency),
      incoming: kind === 'INCOME',
      quiet: kind !== direction,
    })),
    isLate: items.some(({kind}) => kind === 'late'),
    spoken: spokenPayments(items, currency),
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
    const days = groupBy(schedule ? shownItems(schedule) : [], ({date}) => date);
    return new Map([...days].map(([date, items]) => [date, dayOf(items, direction, currency)]));
  }, [schedule, direction, currency]);
  return <PaymentCalendar label='Payment days' payments={payments} {...props} />;
}
