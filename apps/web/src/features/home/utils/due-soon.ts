import type {RecurringSeriesLists} from '@wisp/contracts';
import {addDays, format} from 'date-fns';

import {
  type MonthItem,
  itemsAfterThisMonth,
  monthItems,
} from '@/features/banking/utils/recurring-month';
import {toCents} from '@/utils/money';
import {parseCalendarDate} from '@/utils/month';

const DUE_DAYS = 14;
export const DUE_ROWS = 6;

export const dueUntil = (today: string) =>
  format(addDays(parseCalendarDate(today), DUE_DAYS), 'yyyy-MM-dd');

export function dueSoon(lists: RecurringSeriesLists, today: string) {
  const until = dueUntil(today);
  const items = [...monthItems(lists), ...itemsAfterThisMonth(lists)];
  return {
    late: items.filter(({kind}) => kind === 'late'),
    coming: items.filter(({kind, date}) => kind === 'coming' && date <= until),
  };
}

export const dueTotal = (items: readonly MonthItem[], currency: string | null) =>
  items
    .filter(({series}) => series.direction === 'EXPENSE' && series.currency === currency)
    .reduce((sum, {series}) => sum + toCents(series.typicalAmount), 0);

export const dueRowCount = ({late, coming}: ReturnType<typeof dueSoon>) =>
  Math.min(DUE_ROWS, coming.length + (late.length > 0 ? 1 : 0));
