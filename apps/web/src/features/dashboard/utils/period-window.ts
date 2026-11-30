import type {CashFlowInterval} from '@wisp/contracts';
import {format, startOfWeek, subWeeks} from 'date-fns';

import {parseCalendarDate} from './drill-links';
import {localDate, shiftMonth} from './month';

const WEEKS_SHOWN = 26;
const MONTHS_SHOWN = 12;
const YEARS_SHOWN = 10;

/** A caller tracking the day with `useLocalDate` passes it, so the window and its `asOf` turn over together. */
export function latestWindow(interval: CashFlowInterval, today = localDate()) {
  if (interval === 'week') {
    const thisWeek = startOfWeek(parseCalendarDate(today), {weekStartsOn: 1});
    return {from: format(subWeeks(thisWeek, WEEKS_SHOWN - 1), 'yyyy-MM-dd'), to: today};
  }
  if (interval === 'year')
    return {from: `${Number(today.slice(0, 4)) - (YEARS_SHOWN - 1)}-01-01`, to: today};
  return {from: `${shiftMonth(today.slice(0, 7), -(MONTHS_SHOWN - 1))}-01`, to: today};
}
