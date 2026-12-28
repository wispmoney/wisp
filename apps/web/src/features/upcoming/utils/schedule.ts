import {
  type RecurringSeries,
  type RecurringSeriesDirection,
  type RecurringSeriesList,
  type RecurringSeriesLists,
} from '@wisp/contracts';

import {allSeries, hasMonths} from '@/features/banking/utils/hidden-series';
import {isCounted} from '@/features/banking/utils/recurring-format';
import {
  type MonthItem,
  byDate,
  itemsAfterThisMonth,
  laterSeries,
  monthItems,
} from '@/features/banking/utils/recurring-month';
import {daysAfter} from '@/utils/day-labels';
import {shiftMonth} from '@/utils/month';

import {paidSince} from './cancelling';
import type {PaymentDays} from './payment-days';
import {windowOf} from './window';

const MONTHS_AHEAD = 12;

export type LaterMonth = {month: string; items: MonthItem[]; cents: number | null};

export type KindSchedule = {
  paidSince: RecurringSeries[];
  late: MonthItem[];
  waiting: MonthItem[];
  coming: MonthItem[];
  later: LaterMonth[];
  paid: MonthItem[];
  totalCents: number;
  unconverted: number;
  isUpdating: boolean;
};

export type Schedule = Record<RecurringSeriesDirection, KindSchedule>;

export const KINDS = ['EXPENSE', 'INCOME'] as const satisfies readonly RecurringSeriesDirection[];

export const sumCents = (items: readonly MonthItem[]) =>
  items.reduce((total, {cents}) => total + (cents ?? 0), 0);

export function groupBy<T>(items: readonly T[], keyOf: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return groups;
}

const nextPayment = (series: RecurringSeries): MonthItem => ({
  id: `${series.key}-later-${series.nextExpectedDate}`,
  series,
  date: series.nextExpectedDate,
  kind: 'coming',
  cents: null,
});

export const isRare = ({cadence}: RecurringSeries) =>
  cadence === 'QUARTERLY' || cadence === 'YEARLY';

function laterItems(lists: RecurringSeriesLists, expected: MonthItem[], after: string) {
  const {month} = lists.expenses.thisMonth;
  const rare = allSeries(lists).filter(
    (series) =>
      isCounted(series) &&
      isRare(series) &&
      series.nextExpectedDate.slice(0, 7) < shiftMonth(month, MONTHS_AHEAD),
  );
  const items = new Map<string, MonthItem>();
  for (const item of [...expected, ...[...laterSeries(lists), ...rare].map(nextPayment)]) {
    const key = `${item.series.key} ${item.date}`;
    if (item.date > after && !items.has(key)) items.set(key, item);
  }
  return [...items.values()].sort(byDate);
}

export function scheduleOf(lists: RecurringSeriesLists, today: string): Schedule {
  const {to: lastDay} = windowOf(today);
  const thisMonth = monthItems(lists);
  const expected = [
    ...thisMonth.filter(({kind}) => kind === 'coming'),
    ...itemsAfterThisMonth(lists),
  ].sort(byDate);
  const coming = expected.filter(({date}) => today <= date && date <= lastDay);
  const later = laterItems(lists, expected, lastDay);
  const {month: nextMonth} = lists.expenses.nextMonth;

  const kindOf = (
    direction: RecurringSeriesDirection,
    {series, unconvertedCount}: RecurringSeriesList,
  ): KindSchedule => {
    const own = (items: MonthItem[]) => items.filter(({series}) => series.direction === direction);
    const month = own(thisMonth);
    const window = own(coming);
    return {
      paidSince: series.filter((one) => paidSince(one).length > 0),
      late: month.filter(({kind}) => kind === 'late'),
      waiting: month.filter(({kind, date}) => kind === 'coming' && date < today),
      coming: window,
      later: [...groupBy(own(later), ({date}) => date.slice(0, 7))].map(([name, items]) => ({
        month: name,
        items,
        cents: name <= nextMonth ? sumCents(items) : null,
      })),
      paid: month.filter(({kind}) => kind === 'paid').reverse(),
      totalCents: sumCents(window),
      unconverted: unconvertedCount,
      isUpdating: series.some((one) => hasMonths(one) && one.thisMonth === null),
    };
  };

  return {EXPENSE: kindOf('EXPENSE', lists.expenses), INCOME: kindOf('INCOME', lists.income)};
}

export const shownItems = (schedule: Schedule) =>
  KINDS.flatMap((kind) => {
    const {late, waiting, coming} = schedule[kind];
    return [...late, ...waiting, ...coming];
  });

export const byKind = (items: readonly MonthItem[]) =>
  KINDS.map((kind) => ({kind, own: items.filter(({series}) => series.direction === kind)})).filter(
    ({own}) => own.length > 0,
  );

export const itemsOn = (schedule: Schedule, day: string) =>
  shownItems(schedule).filter(({date}) => date === day);

export function paymentDaysOf(schedule: Schedule, today: string): PaymentDays {
  const later = KINDS.flatMap((kind) => schedule[kind].later.flatMap(({items}) => items));
  const due = [...new Set([...shownItems(schedule), ...later].map(({date}) => date))].sort();
  const {to} = windowOf(today);
  const endOfNextMonth = daysAfter(`${shiftMonth(today.slice(0, 7), 2)}-01`, -1);
  const knownTo = endOfNextMonth > to ? endOfNextMonth : to;
  return {late: due.filter((date) => date < today), due, knownTo};
}
