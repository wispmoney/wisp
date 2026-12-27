import type {
  RecurringExpectedPayment,
  RecurringSeries,
  RecurringSeriesDirection,
  RecurringSeriesList,
  RecurringSeriesLists,
} from '@wisp/contracts';

import {allSeries} from '@/features/banking/utils/hidden-series';
import {isCounted} from '@/features/banking/utils/recurring-format';
import {
  type MonthItem,
  byDate,
  laterSeries,
  monthItems,
  nextMonthItems,
} from '@/features/banking/utils/recurring-month';
import {daysAfter} from '@/utils/day-labels';
import {toCents} from '@/utils/money';
import {shiftMonth} from '@/utils/month';

import {paidSince} from './cancelling';

export const WINDOW_DAYS = 30;
const MONTHS_AHEAD = 12;

export const windowOf = (today: string) => ({
  from: today,
  to: daysAfter(today, WINDOW_DAYS - 1),
});

export type LaterMonth = {month: string; items: MonthItem[]; cents: number | null};

export type KindSchedule = {
  paidSince: RecurringSeries[];
  late: MonthItem[];
  waiting: MonthItem[];
  coming: MonthItem[];
  later: LaterMonth[];
  paid: MonthItem[];
  totalCents: number;
  leftCents: number;
  unconverted: number;
  isUpdating: boolean;
};

export type Schedule = Record<RecurringSeriesDirection, KindSchedule> & {
  firstDay: string;
};

export const sumCents = (items: readonly MonthItem[]) =>
  items.reduce((total, {cents}) => total + (cents ?? 0), 0);

export function groupBy<T>(items: readonly T[], keyOf: (item: T) => string) {
  const groups = new Map<string, T[]>();
  for (const item of items) groups.set(keyOf(item), [...(groups.get(keyOf(item)) ?? []), item]);
  return groups;
}

export function daysPastNextMonth(today: string) {
  const {to} = windowOf(today);
  const from = `${shiftMonth(today.slice(0, 7), 2)}-01`;
  return from <= to ? {from, to} : null;
}

function pastItems(lists: RecurringSeriesLists, past: readonly RecurringExpectedPayment[]) {
  const shown = new Map(
    allSeries(lists)
      .filter(isCounted)
      .map((series) => [series.key, series]),
  );
  return past.flatMap(({date, amount, series: {key}}): MonthItem[] => {
    const series = shown.get(key);
    if (!series) return [];
    const cents = amount === null ? null : toCents(amount);
    return [{id: `${key}-${date}`, series, date, kind: 'coming', cents}];
  });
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

export function scheduleOf(
  lists: RecurringSeriesLists,
  today: string,
  past: readonly RecurringExpectedPayment[] | undefined,
): Schedule {
  const {to: lastDay} = windowOf(today);
  const thisMonth = monthItems(lists);
  const expected = [
    ...thisMonth.filter(({kind}) => kind === 'coming'),
    ...nextMonthItems(lists),
    ...pastItems(lists, past ?? []),
  ].sort(byDate);
  const coming = expected.filter(({date}) => today <= date && date <= lastDay);
  const later = laterItems(lists, expected, lastDay);
  const {month: nextMonth} = lists.expenses.nextMonth;

  const kindOf = (
    direction: RecurringSeriesDirection,
    {series, thisMonth: {remaining}, unconvertedCount}: RecurringSeriesList,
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
      leftCents: toCents(remaining),
      unconverted: unconvertedCount,
      isUpdating: !past || series.some((one) => isCounted(one) && one.thisMonth === null),
    };
  };

  const EXPENSE = kindOf('EXPENSE', lists.expenses);
  const INCOME = kindOf('INCOME', lists.income);
  const firstDay = [EXPENSE, INCOME]
    .flatMap(({late, waiting}) => [...late, ...waiting])
    .reduce((first, {date}) => (date < first ? date : first), today);
  return {EXPENSE, INCOME, firstDay};
}

export const itemsOn = ({late, waiting, coming}: KindSchedule, day: string) =>
  [...late, ...waiting, ...coming].filter(({date}) => date === day);
