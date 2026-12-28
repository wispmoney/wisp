import {useEffect, useMemo, useState} from 'react';

import type {CalendarRows} from '@/components/core/payment-calendar';

import {type PaymentDays, rememberPaymentDays, rememberedPaymentDays} from '../utils/payment-days';
import {type Schedule, paymentDaysOf} from '../utils/schedule';

type Rows = {today: string; known: PaymentDays | undefined; late: string[] | undefined};

const rowsAtOpening = (days: PaymentDays | undefined, today: string): Rows => {
  const known = days ?? rememberedPaymentDays(today);
  return {today, known, late: known?.late};
};

export function useCalendarRows(schedule: Schedule | undefined, today: string): CalendarRows {
  const days = useMemo(() => schedule && paymentDaysOf(schedule, today), [schedule, today]);
  const [rows, setRows] = useState(() => rowsAtOpening(days, today));
  if (rows.today !== today) setRows(rowsAtOpening(days, today));
  else if (!rows.late && days) setRows({...rows, late: days.late});
  useEffect(() => {
    if (days) rememberPaymentDays(days, today);
  }, [days, today]);
  return {late: rows.late ?? [], due: rows.known?.due};
}
