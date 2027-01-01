import {
  type BankTransactionCategory,
  type ExampleTransaction,
  exampleAccount,
} from '@wisp/contracts';

import {toCents} from '@/utils/money';

const ROWS_SHOWN = 3;
const LARGEST_SHOWN = 3;
const RECENT_DAYS = 30;
const DAY_MS = 86_400_000;

type Spent = Omit<ExampleTransaction, 'amount' | 'category'> & {
  category: BankTransactionCategory;
  cents: number;
};

const sumOf = (spent: readonly Spent[]) => spent.reduce((total, {cents}) => total + cents, 0);
const monthOf = (date: string) => date.slice(0, 7);
const dateAt = (time: number) => new Date(time).toISOString().slice(0, 10);
const daysBefore = (date: string, days: number) => dateAt(Date.parse(date) - days * DAY_MS);

function monthAfter(date: string) {
  const next = new Date(date);
  next.setUTCMonth(next.getUTCMonth() + 1);
  return dateAt(next.getTime());
}

const sumIn = (spent: readonly Spent[], category: BankTransactionCategory) =>
  sumOf(spent.filter((one) => one.category === category));

// apps/api/docs/totals-and-reports.md, "Totals and financial events": spending is every counted debit plus refund credits.
const spendingOf = (transactions: readonly ExampleTransaction[]): Spent[] =>
  transactions.flatMap(({category, amount, ...rest}) =>
    category && (amount.startsWith('-') || category === 'REFUND')
      ? [{...rest, category, cents: -toCents(amount)}]
      : [],
  );

const shown = ({name, category, date, cents}: Spent) => ({name, category, date, cents});

function billsAfter(today: string, spending: readonly Spent[]) {
  const debits = spending.filter(({type}) => type === 'DIRECT_DEBIT');
  const bills = [...new Set(debits.map(({name}) => name))].flatMap((name) => {
    const [last, before] = debits.filter((debit) => debit.name === name);
    if (!last || last.cents !== before?.cents || monthAfter(before.date) !== last.date) return [];
    const {category, cents} = last;
    return [{name, category, cents, due: monthAfter(last.date)}];
  });
  return bills
    .filter(({due}) => due > today)
    .toSorted((left, right) => left.due.localeCompare(right.due))
    .slice(0, ROWS_SHOWN);
}

function sortedPayment(
  today: string,
  spending: readonly Spent[],
  accounts: ReturnType<typeof exampleAccount>['accounts'],
) {
  const {name, date, cents, account, suggestions} = spending.find(
    ({category}) => category === 'NEEDS_REVIEW',
  )!;
  const category = suggestions[0]!;
  const recent = spending.filter((one) => one.date > daysBefore(today, RECENT_DAYS));
  const uncategorized = sumIn(recent, 'NEEDS_REVIEW');
  const chosen = sumIn(recent, category);
  return {
    name,
    date,
    cents,
    account: accounts.find(({key}) => key === account)!.name,
    uncategorized: {before: uncategorized, after: uncategorized - cents},
    chosen: {category, before: chosen, after: chosen + cents},
  };
}

function yearOf(spending: readonly Spent[], today: string) {
  const whole = spending.filter(({date}) => monthOf(date) < monthOf(today));
  const largest = [...new Set(whole.map(({category}) => category))]
    .toSorted((left, right) => sumIn(whole, right) - sumIn(whole, left))
    .slice(0, LARGEST_SHOWN);
  const split = (spent: readonly Spent[]) => {
    const named = largest.map((category) => sumIn(spent, category));
    const total = sumOf(spent);
    return {total, parts: [...named, total - named.reduce((sum, one) => sum + one, 0)]};
  };
  const months = [...new Set(whole.map(({date}) => monthOf(date)))].toSorted().map((month) => ({
    month,
    ...split(whole.filter(({date}) => monthOf(date) === month)),
  }));
  const {total, parts} = split(whole);
  return {
    from: months[0]!.month,
    to: months.at(-1)!.month,
    total,
    parts: parts.map((cents, index) => ({category: largest[index] ?? null, cents})),
    months,
  };
}

export function homeFigures(today: string) {
  const {transactions, accounts} = exampleAccount(today);
  const spending = spendingOf(transactions);
  const bought = spending.filter(
    ({type, category}) => type === 'CARD_PAYMENT' && category !== 'NEEDS_REVIEW',
  );
  const bills = billsAfter(today, spending);
  const year = yearOf(spending, today);
  return {
    newest: bought.slice(0, ROWS_SHOWN).map(shown),
    sorting: sortedPayment(today, spending, accounts),
    bills,
    billsTotal: bills.reduce((total, {cents}) => total + cents, 0),
    groceries: {
      month: year.to,
      cents: sumIn(
        spending.filter(({date}) => monthOf(date) === year.to),
        'GROCERIES',
      ),
    },
    year,
    line: shown(
      spending.find(
        ({type, category}) => type === 'DIRECT_DEBIT' && category === 'HOUSING_AND_UTILITIES',
      )!,
    ),
  };
}
