import type {
  BankTransactionCashFlowFilterValue,
  ScopedSpendingPace,
  SpendingComparison,
} from '@wisp/contracts';
import {differenceInCalendarDays, parseISO, subYears} from 'date-fns';

import type {ReadingDays} from '@/features/banking/utils/reading-days';
import {daysWithout, hasEndedWhole, spendingDays} from '@/features/banking/utils/spending-days';
import {toCents} from '@/utils/money';

export type Flow = 'income' | 'left-over';

type InAndOut = {income: number; spending: number};

type FlowDays = ReadingDays & {comparedWhole: number | undefined};

type Amounts = {
  flow: Flow;
  against: SpendingComparison;
  earlier?: ScopedSpendingPace;
  usual?: InAndOut | null;
  today: string;
};

const FLOWS: Record<Flow, BankTransactionCashFlowFilterValue[]> = {
  income: ['INCOME'],
  'left-over': ['INCOME', 'SPENDING'],
};

function amountsByDay({daily, incomeDays}: ScopedSpendingPace, flow: Flow) {
  const incomeOn = new Map<number, number>();
  for (const {day, income} of incomeDays)
    incomeOn.set(day, (incomeOn.get(day) ?? 0) + toCents(income));
  return daily.map(
    ({spending}, index) =>
      (incomeOn.get(index + 1) ?? 0) - (flow === 'income' ? 0 : toCents(spending)),
  );
}

const amountOf = (flow: Flow, {income, spending}: InAndOut) =>
  flow === 'income' ? income : income - spending;

const wholeOf = (flow: Flow, {income, spending}: InAndOut) =>
  flow === 'income' ? income : Math.max(income, spending);

const inAndOutOf = ({income, spending}: ScopedSpendingPace): InAndOut => ({
  income: toCents(income ?? '0'),
  spending: toCents(spending ?? '0'),
});

function addedUp(amounts: number[]) {
  let sum = 0;
  return amounts.map((amount) => (sum += amount));
}

export function flowDays(
  pace: ScopedSpendingPace,
  {flow, against, earlier, usual, today}: Amounts,
): FlowDays {
  const {days, axis, counted, comparison} = spendingDays(pace, {against, today});
  const amounts = amountsByDay(pace, flow);
  const isEmpty = daysWithout(pace, FLOWS[flow]);
  const through = addedUp(amounts);
  const before = earlier && addedUp(amountsByDay(earlier, flow));
  const isWhole = hasEndedWhole(pace, today);
  const comparedOn = (index: number, date: string) => {
    if (against === 'usual')
      return usual && index === pace.daily.length - 1 ? amountOf(flow, usual) : null;
    if (!earlier || !before || before.length === 0) return null;
    const last = before.length - 1;
    if (isWhole && index === pace.daily.length - 1) return before[last] ?? null;
    const sameDay =
      pace.interval === 'year'
        ? differenceInCalendarDays(subYears(parseISO(date), 1), parseISO(earlier.start))
        : index;
    return before[Math.min(sameDay, last)] ?? null;
  };
  const read = days.map(({date, known, only}, index) => ({
    date,
    known,
    through: known ? (through[index] ?? null) : null,
    only: only === null ? null : (amounts[index] ?? null),
    hasNothing: only !== null && isEmpty(index + 1),
    compared: only !== null && comparison === 'compared' ? comparedOn(index, date) : null,
  }));
  const other = against === 'usual' ? usual : earlier && inAndOutOf(earlier);
  return {
    days: read,
    axis: axis?.map(({date}) => ({date, compared: null})),
    counted: counted && (read[counted.day - 1] ?? null),
    comparison,
    comparedWhole: other ? wholeOf(flow, other) : undefined,
  };
}
