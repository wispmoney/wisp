import {
  type BankTransactionCategory,
  type ExampleTransaction,
  USUAL_PERIODS,
  exampleAccount,
  exampleBills,
} from '@wisp/contracts';

import {daysAfter, daysBetween} from '@/utils/calendar-days';
import {toCents} from '@/utils/cents';

export const FIGURES_DAY = '2027-01-18';

const SORTED_SHOPS = ['Lidl', 'Netflix', 'Uber', 'IKEA', 'Booking.com'] as const;
const STATEMENT_SHOPS = ['Lidl', 'Uber', 'Netflix'] as const;
const DEARER = 'Netflix';

export type SortedShop = (typeof SORTED_SHOPS)[number];
export type StatementShop = (typeof STATEMENT_SHOPS)[number];
type Spent = {name: string; category: BankTransactionCategory; date: string; cents: number};

const sumOf = (spent: readonly Spent[]) => spent.reduce((total, {cents}) => total + cents, 0);
const monthOf = (date: string) => date.slice(0, 7);
const dayOf = (date: string) => Number(date.slice(8));
const newest = <T extends {date: string}>(dated: readonly T[]) =>
  dated.reduce((latest, one) => (one.date > latest.date ? one : latest));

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
  const firstDay = `${thisMonth}-01`;
  const days = daysBetween(firstDay, daysAfter(firstDay, 30))
    .filter((date) => monthOf(date) === thisMonth)
    .map((date) => {
      const day = dayOf(date);
      const {spent, usual} = against(day);
      return {
        date,
        spent: day > today ? null : spent,
        usual,
      };
    });
  const largestRise = [...new Set(spending.map(({category}) => category))]
    .filter((category) => category !== 'NEEDS_REVIEW')
    .map((category) => ({
      category,
      ...against(
        today,
        spending.filter((one) => one.category === category),
      ),
    }))
    .reduce((largest, one) => (one.more > largest.more ? one : largest));
  const {spent, more} = against(today);
  return {days, spent, aboveUsual: more, largestRise, dearer: dearerBill(spending)};
}

function dearerBill(spending: readonly Spent[]) {
  const paid = spending.filter(({name}) => name === DEARER);
  const {cents, category} = newest(paid);
  const before = newest(paid.filter((one) => one.cents !== cents));
  const atNewPrice = paid.filter(({date}) => date > before.date);
  return {
    name: DEARER,
    category,
    since: atNewPrice.reduce((first, {date}) => (date < first ? date : first), FIGURES_DAY),
    cents,
    more: cents - before.cents,
  };
}

export function homeFigures() {
  const spending = spendingOf(exampleAccount(FIGURES_DAY).transactions);
  const bills = exampleBills(FIGURES_DAY).map(({amount, ...bill}) => ({
    ...bill,
    cents: toCents(amount),
  }));
  const newestAt = <Shop extends string>(shops: readonly Shop[]) =>
    shops.map((name) => ({...newest(spending.filter((one) => one.name === name)), name}));
  return {
    sorted: newestAt(SORTED_SHOPS),
    onStatement: newestAt(STATEMENT_SHOPS),
    month: monthAgainstUsual(spending),
    bills,
    nextBill: bills.reduce((next, bill) => (bill.date < next.date ? bill : next)),
    billsTotal: bills.reduce((total, {cents}) => total + cents, 0),
  };
}
