import type {ScopedSpendingPace, SpendingComparison} from '@wisp/contracts';
import {differenceInCalendarDays, parseISO, subYears} from 'date-fns';

import type {ReadingDays} from '@/features/banking/utils/reading-days';
import {hasEndedWhole, spendingDays} from '@/features/banking/utils/spending-days';
import {toCents} from '@/utils/money';

export type Flow = 'income' | 'left-over';

type InAndOut = {income: number; spending: number};

export type FlowDays = ReadingDays & {comparedWhole: number | undefined};

type Amounts = {
  flow: Flow;
  against: SpendingComparison;
  earlier?: ScopedSpendingPace;
  usual?: InAndOut | null;
  today: string;
};

function amountsByDay({daily, incomeDays}: ScopedSpendingPace, flow: Flow) {
  const amounts = daily.map(({spending}) => (flow === 'income' ? 0 : 0 - toCents(spending)));
  for (const {day, income} of incomeDays) amounts[day - 1] += toCents(income);
  return amounts;
}

const amountOf = (flow: Flow, {income, spending}: InAndOut) =>
  flow === 'income' ? income : income - spending;

const wholeOf = (flow: Flow, {income, spending}: InAndOut) =>
  flow === 'income' ? income : Math.max(income, spending);

const inAndOutOf = ({income, spending}: ScopedSpendingPace): InAndOut => ({
  income: toCents(income ?? '0'),
  spending: toCents(spending ?? '0'),
});

function daysWithout({daily, incomeDays}: ScopedSpendingPace, flow: Flow) {
  const earned = new Set(
    incomeDays.filter(({income}) => toCents(income) !== 0).map(({day}) => day),
  );
  return daily.map(
    ({day, spending}) => !earned.has(day) && (flow === 'income' || toCents(spending) === 0),
  );
}

function addedUp(amounts: number[]) {
  let sum = 0;
  return amounts.map((amount) => (sum += amount));
}

export function flowDays(
  pace: ScopedSpendingPace,
  {flow, against, earlier, usual, today}: Amounts,
): FlowDays {
  const {days, counted, comparison} = spendingDays(pace, {against, today});
  const amounts = amountsByDay(pace, flow);
  const nothing = daysWithout(pace, flow);
  const through = addedUp(amounts);
  const before = earlier && addedUp(amountsByDay(earlier, flow));
  const isWhole = hasEndedWhole(pace, today);
  const comparedOn = (index: number, date: string) => {
    if (against === 'usual')
      return usual && index === pace.daily.length - 1 ? amountOf(flow, usual) : null;
    if (!earlier || !before || before.length === 0) return null;
    const last = before.length - 1;
    if (isWhole && index === pace.daily.length - 1) return before[last];
    const sameDay =
      pace.interval === 'year'
        ? differenceInCalendarDays(subYears(parseISO(date), 1), parseISO(earlier.start))
        : index;
    return before[Math.min(sameDay, last)];
  };
  const read = days.map(({date, known}, index) => ({
    date,
    known,
    through: known ? through[index] : null,
    only: known ? amounts[index] : null,
    hasNothing: known && nothing[index],
    compared: known && comparison === 'compared' ? comparedOn(index, date) : null,
  }));
  const other = against === 'usual' ? usual : earlier && inAndOutOf(earlier);
  return {
    days: read,
    counted: counted && read[counted.day - 1],
    comparison,
    comparedWhole: other ? wholeOf(flow, other) : undefined,
  };
}
