import type {ScopedSpendingPace, SpendingComparison} from '@wisp/contracts';
import {differenceInCalendarDays, parseISO, subYears} from 'date-fns';

import type {ReadingDays} from '@/features/banking/utils/reading-days';
import {hasEndedWhole, spendingDays} from '@/features/banking/utils/spending-days';
import {toCents} from '@/utils/money';

export type Flow = 'income' | 'left-over';

type Amounts = {
  flow: Flow;
  against: SpendingComparison;
  earlier?: ScopedSpendingPace;
  usual?: number | null;
  today: string;
};

function amountsByDay({daily, incomeDays}: ScopedSpendingPace, flow: Flow) {
  const amounts = daily.map(({spending}) => (flow === 'income' ? 0 : 0 - toCents(spending)));
  for (const {day, income} of incomeDays) amounts[day - 1] += toCents(income);
  return amounts;
}

function addedUp(amounts: number[]) {
  let sum = 0;
  return amounts.map((amount) => (sum += amount));
}

export function flowDays(
  pace: ScopedSpendingPace,
  {flow, against, earlier, usual, today}: Amounts,
): ReadingDays {
  const {days, counted, comparison} = spendingDays(pace, {against, today});
  const amounts = amountsByDay(pace, flow);
  const through = addedUp(amounts);
  const before = earlier && addedUp(amountsByDay(earlier, flow));
  const isWhole = hasEndedWhole(pace, today);
  const comparedOn = (index: number, date: string) => {
    if (against === 'usual') return index === pace.daily.length - 1 ? (usual ?? null) : null;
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
    compared: known && comparison === 'compared' ? comparedOn(index, date) : null,
  }));
  return {days: read, counted: counted && read[counted.day - 1], comparison};
}
