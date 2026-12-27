import type {BreakdownInterval} from '@wisp/contracts';

import type {CalendarPeriod} from '@/features/banking/utils/shown-period';
import {formatMonth, monthDates} from '@/utils/month';

export type SpendingPeriod = {
  interval: BreakdownInterval;
  at: string;
  start: string;
  end: string;
  name: string;
  running: boolean;
};

const currentAt = (interval: BreakdownInterval, today: string) =>
  today.slice(0, interval === 'month' ? 7 : 4);

export function spendingPeriod(asked: CalendarPeriod | undefined, today: string): SpendingPeriod {
  const interval = typeof asked === 'number' ? 'year' : 'month';
  const current = currentAt(interval, today);
  const at = asked === undefined || String(asked) > current ? current : String(asked);
  const {from: start, to: end} =
    interval === 'month' ? monthDates(at) : {from: `${at}-01-01`, to: `${at}-12-31`};
  return {
    interval,
    at,
    start,
    end,
    name: interval === 'month' ? formatMonth(at) : at,
    running: at === current,
  };
}
