import type {RecurringSeries, RecurringSeriesList, RecurringSeriesLists} from '@wisp/contracts';

import {centsToDecimal, toCents} from '@/utils/money';

import {isCounted} from './recurring-format';

type Months = Pick<RecurringSeries, 'thisMonth' | 'nextMonth' | 'dueAfterNextMonth'>;

const NO_MONTHS: Months = {thisMonth: null, nextMonth: null, dueAfterNextMonth: []};

const paidOnly = ({thisMonth, nextMonth}: Months): Months => ({
  thisMonth: thisMonth && {...thisMonth, due: []},
  nextMonth: nextMonth && {...nextMonth, due: []},
  dueAfterNextMonth: [],
});

function shownMonths(series: RecurringSeries, known: Months): Months {
  if (isCounted(series)) return known;
  return series.cancellation && !series.hidden ? paidOnly(known) : NO_MONTHS;
}

export const allSeries = ({expenses, income}: RecurringSeriesLists) => [
  ...expenses.series,
  ...income.series,
];

const sum = (payments: readonly {amount: string | null}[] | undefined) =>
  (payments ?? []).reduce((total, {amount}) => total + toCents(amount ?? '0'), 0);

const shareOf = (series: RecurringSeries) => ({
  monthly: isCounted(series) ? toCents(series.monthlyEquivalent ?? '0') : 0,
  unconverted: Number(isCounted(series) && series.monthlyEquivalent === null),
  paid: sum(series.thisMonth?.paid),
  due: sum(series.thisMonth?.due),
  dueNext: sum(series.nextMonth?.due),
});

function withOne(list: RecurringSeriesList, next: RecurringSeries): RecurringSeriesList {
  const now = list.series.find(({key}) => key === next.key);
  if (!now) return list;
  const [before, after] = [shareOf(now), shareOf(next)];
  const moved = (figure: string, part: Exclude<keyof typeof before, 'unconverted'>) =>
    centsToDecimal(toCents(figure) + after[part] - before[part]);
  return {
    ...list,
    series: list.series.map((one) => (one === now ? next : one)),
    monthlyTotal: moved(list.monthlyTotal, 'monthly'),
    unconvertedCount: list.unconvertedCount + after.unconverted - before.unconverted,
    thisMonth: {
      ...list.thisMonth,
      paid: moved(list.thisMonth.paid, 'paid'),
      remaining: moved(list.thisMonth.remaining, 'due'),
    },
    nextMonth: {...list.nextMonth, remaining: moved(list.nextMonth.remaining, 'dueNext')},
  };
}

export function withHidden<Lists extends RecurringSeriesLists>(
  lists: Lists,
  key: string,
  hidden: boolean,
  {thisMonth, nextMonth, dueAfterNextMonth}: Months,
): Lists {
  const now = allSeries(lists).find((one) => one.key === key);
  if (!now || now.hidden === hidden) return lists;
  const shown = {...now, hidden};
  const next = {...shown, ...shownMonths(shown, {thisMonth, nextMonth, dueAfterNextMonth})};
  return {...lists, expenses: withOne(lists.expenses, next), income: withOne(lists.income, next)};
}

export const hiddenKeys = (lists: RecurringSeriesLists | undefined) =>
  new Set((lists ? allSeries(lists) : []).filter(({hidden}) => hidden).map(({key}) => key));
