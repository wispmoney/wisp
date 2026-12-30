import {useEffect, useMemo, useState} from 'react';

import {type CalendarRows, calendarWeeks} from '@/components/core/calendar-weeks';
import {LOW_WEEKS, saveKnownSize} from '@/utils/known-sizes';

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

function rememberLowWeeks({late, due, knownTo}: PaymentDays, today: string) {
  const {to} = windowOf(today);
  const coming = due.filter((day) => !late.includes(day));
  const rows = {late: [], high: mayHavePayments({late: [], due: coming, knownTo}, to)};
  saveKnownSize(LOW_WEEKS, calendarWeeks({rows, to, today, isWide: false}).lowWeeks.length);
}

export function useCalendarRows(schedule: Schedule | undefined, today: string): CalendarRows {
  const days = useMemo(() => schedule && paymentDaysOf(schedule, today), [schedule, today]);
  const [rows, setRows] = useState(() => rowsAtOpening(days, today));
  if (rows.today !== today) setRows(rowsAtOpening(days, today));
  useEffect(() => {
    if (!days) return;
    rememberPaymentDays(days, today);
    rememberLowWeeks(days, today);
  }, [days, today]);
  return rows;
}
