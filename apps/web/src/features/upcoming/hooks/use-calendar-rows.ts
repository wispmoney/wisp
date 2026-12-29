import {useEffect, useMemo, useState} from 'react';

import type {CalendarRows} from '@/components/core/calendar-weeks';

import {
  type PaymentDays,
  mayHavePayments,
  rememberPaymentDays,
  rememberedPaymentDays,
} from '../utils/payment-days';
import {type Schedule, paymentDaysOf} from '../utils/schedule';
import {windowOf} from '../utils/window';

const rowsAtOpening = (days: PaymentDays | undefined, today: string) => {
  const known = days ?? rememberedPaymentDays(today);
  return {
    today,
    late: known?.late ?? [],
    high: known && mayHavePayments(known, windowOf(today).to),
  };
};

export function useCalendarRows(schedule: Schedule | undefined, today: string): CalendarRows {
  const days = useMemo(() => schedule && paymentDaysOf(schedule, today), [schedule, today]);
  const [rows, setRows] = useState(() => rowsAtOpening(days, today));
  if (rows.today !== today) setRows(rowsAtOpening(days, today));
  useEffect(() => {
    if (days) rememberPaymentDays(days, today);
  }, [days, today]);
  return rows;
}
