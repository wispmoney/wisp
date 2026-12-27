import type {ScopedSpendingPace, SpendingPaceCategory} from '@wisp/contracts';

import {type SpendingDay, spendingDays} from '@/features/banking/utils/spending-days';
import {toCents} from '@/utils/money';

type RunningCategory = {category: SpendingPaceCategory['category']; byDay: number[]};

export type PeriodDays = {
  days: SpendingDay[];
  last: SpendingDay | null;
  categories: RunningCategory[];
  income: number[];
};

export type CountedDays = {
  through: SpendingDay;
  isPicked: boolean;
  share: number;
  categories: {category: RunningCategory['category']; cents: number | null}[];
  income: number | null;
  leftOver: number | null;
};

function runningTotal(length: number, amounts: {day: number; amount: string}[]) {
  const cents = Array<number>(length).fill(0);
  for (const {day, amount} of amounts) cents[day - 1] += toCents(amount);
  let total = 0;
  return cents.map((ofDay) => (total += ofDay));
}

export function periodDays(pace: ScopedSpendingPace, today: string): PeriodDays {
  const {days, counted} = spendingDays(pace, {against: 'usual', today});
  const {length} = pace.daily;
  return {
    days,
    last: counted,
    categories: pace.categories.map(({category, days}) => ({
      category,
      byDay: runningTotal(
        length,
        days.map(({day, spending}) => ({day, amount: spending})),
      ),
    })),
    income: runningTotal(
      length,
      pace.incomeDays.map(({day, income}) => ({day, amount: income})),
    ),
  };
}

export function countedDays(
  {days, last, categories, income}: PeriodDays,
  pickedDay: string | undefined,
): CountedDays | null {
  if (!last) return null;
  const picked = days.find(({date}) => date === pickedDay);
  const through = picked ?? last;
  const at = through.day - 1;
  const spent = through.through;
  const total = last.through ?? 0;
  const received = spent === null ? null : income[at];
  return {
    through,
    isPicked: through !== last,
    share: spent === null || total <= 0 ? Number(spent !== null) : spent / total,
    categories: categories.map(({category, byDay}) => ({
      category,
      cents: spent === null ? null : byDay[at],
    })),
    income: received,
    leftOver: received === null ? null : received - spent!,
  };
}
