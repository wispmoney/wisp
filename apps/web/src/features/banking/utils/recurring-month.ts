import type {RecurringDuePayment, RecurringSeries, RecurringSeriesLists} from '@wisp/contracts';

import {formatMoney, toCents} from '@/features/dashboard/utils/money';
import {countLabel} from '@/features/merchants/utils/merchant-format';

import {formatAmount, formatEstimate, signed} from './recurring-format';

export type MonthItemKind = 'late' | 'coming' | 'paid';

/** One payment of a counted series: made this month, still due, or expected next month. */
export type MonthItem = {
  /** Unique on the page, even for two payments of one series on one day. */
  id: string;
  series: RecurringSeries;
  date: string;
  kind: MonthItemKind;
  /** Base-currency cents; null until converted, or while the series has no usual base amount. */
  cents: number | null;
};

type Counted = RecurringSeries & {
  thisMonth: NonNullable<RecurringSeries['thisMonth']>;
  nextMonth: NonNullable<RecurringSeries['nextMonth']>;
};

const counted = ({expenses, income}: RecurringSeriesLists) =>
  [...expenses.series, ...income.series].filter(
    (one): one is Counted => one.thisMonth !== null && one.nextMonth !== null,
  );

const cents = (amount: string | null) => (amount === null ? null : toCents(amount));

const byDate = (a: MonthItem, b: MonthItem) =>
  a.date.localeCompare(b.date) || a.series.name.localeCompare(b.series.name);

const dueItems = (series: Counted, due: RecurringDuePayment[], prefix: string) =>
  due.map(({date, amount, late}, index): MonthItem => ({
    id: `${series.key}-${prefix}-${index}`,
    series,
    date,
    kind: late ? 'late' : 'coming',
    cents: cents(amount),
  }));

/** This month's payments, oldest first. Their cents add up to the lists' `thisMonth` paid and remaining. */
export function monthItems(lists: RecurringSeriesLists): MonthItem[] {
  return counted(lists)
    .flatMap((series) => [
      ...series.thisMonth.paid.map(({date, amount}, index): MonthItem => ({
        id: `${series.key}-paid-${index}`,
        series,
        date,
        kind: 'paid',
        cents: cents(amount),
      })),
      ...dueItems(series, series.thisMonth.due, 'due'),
    ])
    .sort(byDate);
}

/** Every payment expected next month, oldest first. Their cents add up to the lists' `nextMonth` remaining. */
export function nextMonthItems(lists: RecurringSeriesLists): MonthItem[] {
  return counted(lists)
    .flatMap((series) => dueItems(series, series.nextMonth.due, 'next'))
    .sort(byDate);
}

/** Counted series with nothing this month or next (a quarterly or yearly bill), soonest first. */
export function laterSeries(lists: RecurringSeriesLists): RecurringSeries[] {
  return counted(lists)
    .filter(
      ({thisMonth, nextMonth}) =>
        thisMonth.paid.length + thisMonth.due.length + nextMonth.due.length === 0,
    )
    .sort(
      (a, b) =>
        a.nextExpectedDate.localeCompare(b.nextExpectedDate) || a.name.localeCompare(b.name),
    );
}

/** What some payments take out (bills) and bring in (income), in base-currency cents. */
/** Ended and hidden series, each most recently paid first, bills and income together. */
export function pastSeries(lists: RecurringSeriesLists) {
  const all = [...lists.expenses.series, ...lists.income.series].sort(
    (a, b) => b.lastDate.localeCompare(a.lastDate) || a.name.localeCompare(b.name),
  );
  return {
    ended: all.filter((series) => !series.hidden && series.status === 'ENDED'),
    hidden: all.filter((series) => series.hidden),
  };
}

export function itemTotals(items: readonly MonthItem[]) {
  const sum = (direction: RecurringSeries['direction']) =>
    items
      .filter(({series}) => series.direction === direction)
      .reduce((total, item) => total + (item.cents ?? 0), 0);
  return {out: sum('EXPENSE'), in: sum('INCOME')};
}

function paidAmount(series: RecurringSeries, date: string) {
  return (
    series.recentPayments.find((payment) => payment.date === date)?.amount ??
    series.priceHistory?.find(({from, to}) => from <= date && date <= to)?.amount ??
    null
  );
}

/**
 * A payment's amount in the base currency where the API gave one, otherwise in the series' own: what was paid, or the
 * usual amount for one still to come. A varying amount not yet paid is an estimate: "about €63".
 */
export function itemAmount({series, cents, kind, date}: MonthItem, baseCurrency: string | null) {
  const paid = cents === null && kind === 'paid' ? paidAmount(series, date) : null;
  if (paid !== null) return signed(series, formatMoney(paid, series.currency));
  if (cents === null) return signed(series, formatAmount(series));
  return signed(
    series,
    kind !== 'paid' && series.amountKind === 'VARIABLE'
      ? formatEstimate(cents / 100, baseCurrency)
      : formatMoney(cents / 100, baseCurrency),
  );
}

/** Said beside a figure that leaves out payments whose amount has no base-currency value yet. */
export const unconvertedNote = (count: number) =>
  `${countLabel(count, 'amount')} not converted yet`;
