import type {RecurringDuePayment, RecurringSeries, RecurringSeriesLists} from '@wisp/contracts';

import {realText} from '@/utils/account-numbers';
import {toCents} from '@/utils/cents';
import {formatMoney} from '@/utils/money';

import {formatAmount, formatEstimate, signed} from './recurring-format';

type MonthItemKind = 'late' | 'coming' | 'paid';

export type MonthItem = {
  id: string;
  series: RecurringSeries;
  date: string;
  kind: MonthItemKind;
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

export const byDate = (a: MonthItem, b: MonthItem) =>
  a.date.localeCompare(b.date) || realText(a.series.name).localeCompare(realText(b.series.name));

const dueItems = (series: Counted, due: RecurringDuePayment[], prefix: string) =>
  due.map(({date, amount, late}, index): MonthItem => ({
    id: `${series.key}-${prefix}-${index}`,
    series,
    date,
    kind: late ? 'late' : 'coming',
    cents: cents(amount),
  }));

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

export function itemsAfterThisMonth(lists: RecurringSeriesLists): MonthItem[] {
  return counted(lists)
    .flatMap((series) =>
      dueItems(series, [...series.nextMonth.due, ...series.dueAfterNextMonth], 'next'),
    )
    .sort(byDate);
}

export function laterSeries(lists: RecurringSeriesLists): RecurringSeries[] {
  return counted(lists)
    .filter(
      ({status, thisMonth, nextMonth}) =>
        status === 'ACTIVE' &&
        thisMonth.paid.length + thisMonth.due.length + nextMonth.due.length === 0,
    )
    .sort(
      (a, b) =>
        a.nextExpectedDate.localeCompare(b.nextExpectedDate) ||
        realText(a.name).localeCompare(realText(b.name)),
    );
}

export function pastSeries(lists: RecurringSeriesLists) {
  const all = [...lists.expenses.series, ...lists.income.series].sort(
    (a, b) =>
      b.lastDate.localeCompare(a.lastDate) || realText(a.name).localeCompare(realText(b.name)),
  );
  return {
    ended: all.filter((series) => !series.hidden && series.status === 'ENDED'),
    hidden: all.filter((series) => series.hidden),
  };
}

function paidAmount(series: RecurringSeries, date: string) {
  return (
    series.recentPayments.find((payment) => payment.date === date)?.amount ??
    series.priceHistory?.find(({from, to}) => from <= date && date <= to)?.amount ??
    null
  );
}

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
