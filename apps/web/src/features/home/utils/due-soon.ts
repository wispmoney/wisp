import type {RecurringSeriesLists} from '@wisp/contracts';
import {addDays, format} from 'date-fns';

import {type MonthItem, monthItems, nextMonthItems} from '@/features/banking/utils/recurring-month';
import {parseCalendarDate} from '@/features/dashboard/utils/drill-links';
import {toCents} from '@/features/dashboard/utils/money';

const DUE_DAYS = 14;
/** The most rows Coming up takes; its late payments share one. */
export const DUE_ROWS = 6;

/** The last day Home looks ahead to. */
export const dueUntil = (today: string) =>
  format(addDays(parseCalendarDate(today), DUE_DAYS), 'yyyy-MM-dd');

/** The payments that are late, oldest first, and what is expected from `today` through `dueUntil`, soonest first. */
export function dueSoon(lists: RecurringSeriesLists, today: string) {
  const until = dueUntil(today);
  const items = [...monthItems(lists), ...nextMonthItems(lists)];
  return {
    late: items.filter(({kind}) => kind === 'late'),
    coming: items.filter(({kind, date}) => kind === 'coming' && date >= today && date <= until),
  };
}

/** The bills among `items` in `currency`, in cents. Bills in another currency have no amount to add until paid. */
export const dueTotal = (items: readonly MonthItem[], currency: string | null) =>
  items
    .filter(({series}) => series.direction === 'EXPENSE' && series.currency === currency)
    .reduce((sum, {series}) => sum + toCents(series.typicalAmount), 0);

/** How many rows Coming up takes. */
export const dueRowCount = ({late, coming}: ReturnType<typeof dueSoon>) =>
  Math.min(DUE_ROWS, coming.length + (late.length > 0 ? 1 : 0));
