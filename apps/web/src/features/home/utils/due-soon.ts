import type {RecurringSeriesLists} from '@wisp/contracts';
import {addDays, format} from 'date-fns';

import {itemsAfterThisMonth, monthItems} from '@/features/banking/utils/recurring-month';
import {parseCalendarDate} from '@/utils/month';

const DUE_DAYS = 14;
const DUE_ROWS = 3;

const dueUntil = (today: string) =>
  format(addDays(parseCalendarDate(today), DUE_DAYS), 'yyyy-MM-dd');

export function dueSoon(lists: RecurringSeriesLists, today: string) {
  const until = dueUntil(today);
  const items = [...monthItems(lists), ...itemsAfterThisMonth(lists)];
  return {
    late: items.filter(({kind}) => kind === 'late'),
    coming: items.filter(({kind, date}) => kind === 'coming' && date <= until),
  };
}

export function dueRows({late, coming}: ReturnType<typeof dueSoon>) {
  const items = [...late, ...coming];
  return {shown: items.slice(0, DUE_ROWS), more: Math.max(0, items.length - DUE_ROWS)};
}
