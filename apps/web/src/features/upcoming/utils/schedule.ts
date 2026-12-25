import type {
  RecurringExpectedPayments,
  RecurringSeries,
  RecurringSeriesDirection,
  RecurringSeriesList,
  RecurringSeriesLists,
} from '@wisp/contracts';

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

export const WINDOW_DAYS = 30;
const MONTHS_AHEAD = 12;

export const windowOf = (today: string) => ({
  from: today,
  to: daysAfter(today, WINDOW_DAYS - 1),
});

export type LaterMonth = {month: string; items: MonthItem[]; cents: number | null};

export type KindSchedule = {
  late: MonthItem[];
  waiting: MonthItem[];
  coming: MonthItem[];
  later: LaterMonth[];
  paid: MonthItem[];
  totalCents: number;
  leftCents: number;
  paidCents: number;
  unconverted: number;
  hasMonth: boolean;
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

function comingItems(lists: RecurringSeriesLists, expected: RecurringExpectedPayments) {
  const shown = new Map(
    [...lists.expenses.series, ...lists.income.series]
      .filter(isCounted)
      .map((series) => [series.key, series]),
  );
  return expected.payments
    .flatMap(({date, amount, series: {key}}): MonthItem[] => {
      const series = shown.get(key);
      if (!series) return [];
      const cents = amount === null ? null : toCents(amount);
      return [{id: `${key}-${date}`, series, date, kind: 'coming', cents}];
    })
    .sort(byDate);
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

function laterItems(lists: RecurringSeriesLists, thisMonth: MonthItem[], after: string) {
  const {month} = lists.expenses.thisMonth;
  const rare = [...lists.expenses.series, ...lists.income.series].filter(
    (series) =>
      isCounted(series) &&
      isRare(series) &&
      series.nextExpectedDate.slice(0, 7) < shiftMonth(month, MONTHS_AHEAD),
  );
  const items = new Map<string, MonthItem>();
  for (const item of [
    ...thisMonth.filter(({kind}) => kind === 'coming'),
    ...nextMonthItems(lists),
    ...[...laterSeries(lists), ...rare].map(nextPayment),
  ]) {
    const key = `${item.series.key} ${item.date}`;
    if (item.date > after && !items.has(key)) items.set(key, item);
  }
  return [...items.values()].sort(byDate);
}

export const lateItems = (lists: RecurringSeriesLists) =>
  monthItems(lists).filter(({kind}) => kind === 'late');

export function scheduleOf(
  lists: RecurringSeriesLists,
  expected: RecurringExpectedPayments,
): Schedule {
  const {from: today, to: lastDay} = expected;
  const thisMonth = monthItems(lists);
  const coming = comingItems(lists, expected);
  const later = laterItems(lists, thisMonth, lastDay);
  const {month: nextMonth} = lists.expenses.nextMonth;

  const kindOf = (
    direction: RecurringSeriesDirection,
    {thisMonth: {remaining, paid}, unconvertedCount}: RecurringSeriesList,
  ): KindSchedule => {
    const own = (items: MonthItem[]) => items.filter(({series}) => series.direction === direction);
    const month = own(thisMonth);
    const window = own(coming);
    return {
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
      paidCents: toCents(paid),
      unconverted: unconvertedCount,
      hasMonth: month.length > 0,
    };
  };

  const EXPENSE = kindOf('EXPENSE', lists.expenses);
  const INCOME = kindOf('INCOME', lists.income);
  const firstDay = [EXPENSE, INCOME]
    .flatMap(({late, waiting}) => [...late, ...waiting])
    .reduce((first, {date}) => (date < first ? date : first), today);
  return {EXPENSE, INCOME, firstDay};
}

export const LATE_SECTION = 'upcoming-late';

export const itemsOn = ({late, waiting, coming}: KindSchedule, day: string) =>
  [...late, ...waiting, ...coming].filter(({date}) => date === day);
