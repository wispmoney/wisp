import {
  type BankTransactionCategory,
  type ExampleTransaction,
  USUAL_PERIODS,
  exampleAccount,
  exampleBills,
} from '@wisp/contracts';

import {toCents} from '@/utils/cents';

export const FIGURES_DAY = '2027-01-18';

const SORTED_SHOPS = ['Lidl', 'Netflix', 'Uber', 'IKEA', 'Booking.com'] as const;
const DEARER = 'Netflix';
const RISES_SHOWN = 2;

type Spent = {name: string; category: BankTransactionCategory; date: string; cents: number};

const sumOf = (spent: readonly Spent[]) => spent.reduce((total, {cents}) => total + cents, 0);
const monthOf = (date: string) => date.slice(0, 7);
const dayOf = (date: string) => Number(date.slice(8));

// apps/api/docs/totals-and-reports.md, "Totals and financial events": spending is every counted debit plus refund credits.
const spendingOf = (transactions: readonly ExampleTransaction[]): Spent[] =>
  transactions.flatMap(({name, date, category, amount}) =>
    category && (amount.startsWith('-') || category === 'REFUND')
      ? [{name, date, category, cents: -toCents(amount)}]
      : [],
  );

function monthAgainstUsual(spending: readonly Spent[]) {
  const thisMonth = monthOf(FIGURES_DAY);
  const earlier = [...new Set(spending.map(({date}) => monthOf(date)))]
    .filter((month) => month < thisMonth)
    .toSorted()
    .slice(-USUAL_PERIODS.month);
  const spentIn = (month: string, day: number, spent = spending) =>
    sumOf(spent.filter(({date}) => monthOf(date) === month && dayOf(date) <= day));
  const against = (day: number, spent = spending) => {
    const now = spentIn(thisMonth, day, spent);
    const before = earlier.reduce((total, month) => total + spentIn(month, day, spent), 0);
    const usual = Math.round(before / earlier.length);
    return {spent: now, usual, more: now - usual};
  };

  const today = dayOf(FIGURES_DAY);
  const [year, month] = thisMonth.split('-').map(Number);
  const lastDay = new Date(Date.UTC(year!, month!, 0)).getUTCDate();
  const days = Array.from({length: lastDay}, (_, index) => {
    const day = index + 1;
    const {spent, usual} = against(day);
    return {
      date: `${thisMonth}-${String(day).padStart(2, '0')}`,
      spent: day > today ? null : spent,
      usual,
    };
  });
  const rises = [...new Set(spending.map(({category}) => category))]
    .filter((category) => category !== 'NEEDS_REVIEW')
    .map((category) => ({
      category,
      ...against(
        today,
        spending.filter((one) => one.category === category),
      ),
    }))
    .toSorted((left, right) => right.more - left.more)
    .slice(0, RISES_SHOWN);
  const {spent, more} = against(today);
  return {days, spent, aboveUsual: more, rises, dearer: dearerBill(spending)};
}

function dearerBill(spending: readonly Spent[]) {
  const [latest, before] = spending.filter(({name}) => name === DEARER);
  return {
    name: DEARER,
    since: latest!.date,
    cents: latest!.cents,
    more: latest!.cents - before!.cents,
  };
}

export function homeFigures() {
  const spending = spendingOf(exampleAccount(FIGURES_DAY).transactions);
  const bills = exampleBills(FIGURES_DAY).map(({amount, ...bill}) => ({
    ...bill,
    cents: toCents(amount),
  }));
  return {
    sorted: SORTED_SHOPS.map((shop) => spending.find(({name}) => name === shop)!),
    month: monthAgainstUsual(spending),
    bills,
    billsTotal: bills.reduce((total, {cents}) => total + cents, 0),
  };
}
