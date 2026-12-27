import type {
  RecurringSeries,
  RecurringSeriesList,
  RecurringSeriesLists,
  RecurringSeriesThisMonth,
} from '@wisp/contracts';
import {describe, expect, test} from 'vitest';

import {withHidden} from '../../src/features/banking/utils/hidden-series';
import {isCounted} from '../../src/features/banking/utils/recurring-format';
import type {MonthItem} from '../../src/features/banking/utils/recurring-month';
import {
  type KindSchedule,
  daysPastNextMonth,
  scheduleOf,
  sumCents,
} from '../../src/features/upcoming/utils/schedule';
import {shiftMonth} from '../../src/utils/month';

type Bill = Pick<RecurringSeries, 'name'> &
  Partial<Omit<RecurringSeries, 'thisMonth' | 'nextMonth'>> & {
    price?: string | null;
    paid?: string[];
    late?: string[];
    due?: string[];
    next?: string[];
    after?: string[];
  };

function readOn(today: string, bills: Bill[]) {
  const month = today.slice(0, 7);
  const priceOf = ({price}: Bill) => (price === undefined ? '10.00' : price);
  const seriesOf = (bill: Bill): RecurringSeries => {
    const {name, paid = [], late = [], due = [], next = [], after = []} = bill;
    const amount = priceOf(bill);
    const on = (isLate: boolean) => (date: string) => ({date, amount, late: isLate});
    const counted = !bill.hidden && bill.status !== 'ENDED';
    const months = {
      thisMonth: {
        paid: paid.map((date) => ({date, amount})),
        due: [...late.map(on(true)), ...due.map(on(false))],
      },
      nextMonth: {paid: [], due: next.map(on(false))},
    } satisfies Record<string, RecurringSeriesThisMonth>;
    return {
      key: name,
      direction: 'EXPENSE',
      cadence: 'MONTHLY',
      status: 'ACTIVE',
      hidden: false,
      monthlyEquivalent: amount,
      nextExpectedDate: [...late, ...due, ...next, ...after][0],
      ...bill,
      thisMonth: counted ? months.thisMonth : null,
      nextMonth: counted ? months.nextMonth : null,
    } as RecurringSeries;
  };
  const all = bills.map(seriesOf);
  const sum = (amounts: (string | null)[]) =>
    amounts.reduce((total, amount) => total + Number(amount ?? 0), 0).toFixed(2);
  const listOf = (direction: RecurringSeries['direction']) => {
    const series = all.filter((one) => one.direction === direction);
    const months = series.flatMap(({thisMonth}) => thisMonth ?? []);
    return {
      series,
      unconvertedCount: series.filter((one) => isCounted(one) && one.monthlyEquivalent === null)
        .length,
      thisMonth: {
        month,
        paid: sum(months.flatMap(({paid}) => paid.map(({amount}) => amount))),
        remaining: sum(months.flatMap(({due}) => due.map(({amount}) => amount))),
      },
      nextMonth: {
        month: shiftMonth(month, 1),
        remaining: sum(
          series.flatMap(({nextMonth}) => nextMonth?.due ?? []).map(({amount}) => amount),
        ),
      },
      monthlyTotal: sum(series.filter(isCounted).map((one) => one.monthlyEquivalent)),
      baseCurrency: 'EUR',
    } as RecurringSeriesList;
  };
  const lists: RecurringSeriesLists = {expenses: listOf('EXPENSE'), income: listOf('INCOME')};
  const days = daysPastNextMonth(today);
  const past = bills.flatMap(({after = [], ...bill}, index) =>
    after
      .filter((date) => days && days.from <= date && date <= days.to)
      .map((date) => ({date, amount: priceOf(bill), series: all[index]})),
  );
  return {lists, past};
}

function answersOn(today: string, bills: Bill[]) {
  const {lists, past} = readOn(today, bills);
  return scheduleOf(lists, today, past);
}

const lines = (items: MonthItem[]) => items.map(({date, series}) => `${date} ${series.name}`);
const shown = ({late, waiting, coming, later, paid}: KindSchedule) => ({
  late: lines(late),
  waiting: lines(waiting),
  coming: lines(coming),
  later: Object.fromEntries(later.map(({month, items}) => [month, lines(items)])),
  paid: lines(paid),
});

test('on the 5th, the 30 days cross into next month and the rest of next month is later', () => {
  const {EXPENSE, firstDay} = answersOn('2026-10-05', [
    {name: 'Rent', price: '650.00', paid: ['2026-10-01'], next: ['2026-11-01']},
    {name: 'Phone', late: ['2026-09-28'], due: ['2026-10-28'], next: ['2026-11-28']},
    {name: 'Water', due: ['2026-10-04'], next: ['2026-11-04']},
    {name: 'Gym', due: ['2026-10-05'], next: ['2026-11-05']},
  ]);
  expect(shown(EXPENSE)).toEqual({
    late: ['2026-09-28 Phone'],
    waiting: ['2026-10-04 Water'],
    coming: ['2026-10-05 Gym', '2026-10-28 Phone', '2026-11-01 Rent'],
    later: {'2026-11': ['2026-11-04 Water', '2026-11-05 Gym', '2026-11-28 Phone']},
    paid: ['2026-10-01 Rent'],
  });
  expect(EXPENSE).toMatchObject({totalCents: 67_000, leftCents: 4_000});
  expect(EXPENSE.later[0].cents).toBe(3_000);
  expect(firstDay).toBe('2026-09-28');
});

test('on the first of a month with 31 days, a bill due on the 31st is later and still left to pay', () => {
  const {EXPENSE} = answersOn('2026-10-01', [
    {name: 'Loan', due: ['2026-10-31'], next: ['2026-11-30']},
    {name: 'Phone', due: ['2026-10-30'], next: ['2026-11-30']},
  ]);
  expect(shown(EXPENSE)).toMatchObject({
    coming: ['2026-10-30 Phone'],
    later: {
      '2026-10': ['2026-10-31 Loan'],
      '2026-11': ['2026-11-30 Loan', '2026-11-30 Phone'],
    },
  });
  expect(EXPENSE).toMatchObject({totalCents: 1_000, leftCents: 2_000});
});

test('on the last day of January, the 30 days reach the first of March', () => {
  const {EXPENSE} = answersOn('2027-01-31', [
    {name: 'Rent', paid: ['2027-01-01'], next: ['2027-02-01'], after: ['2027-03-01']},
    {name: 'Loan', due: ['2027-01-31'], next: ['2027-02-28']},
  ]);
  expect(shown(EXPENSE)).toMatchObject({
    coming: ['2027-01-31 Loan', '2027-02-01 Rent', '2027-02-28 Loan', '2027-03-01 Rent'],
    later: {},
  });
  expect(EXPENSE).toMatchObject({totalCents: 4_000, leftCents: 1_000, isUpdating: false});
});

test('on the last day of January, the figures are updating until the first of March is read', () => {
  const {lists} = readOn('2027-01-31', [{name: 'Rent', next: ['2027-02-01']}]);
  expect(scheduleOf(lists, '2027-01-31', undefined).EXPENSE.isUpdating).toBe(true);
});

test('on 1 March, a bill late since February counts for March and today’s bill is in the 30 days', () => {
  const {EXPENSE, firstDay} = answersOn('2027-03-01', [
    {name: 'Loan', late: ['2027-02-28'], due: ['2027-03-31'], next: ['2027-04-30']},
    {name: 'Rent', due: ['2027-03-01'], next: ['2027-04-01']},
  ]);
  expect(shown(EXPENSE)).toMatchObject({
    late: ['2027-02-28 Loan'],
    coming: ['2027-03-01 Rent'],
    later: {'2027-03': ['2027-03-31 Loan'], '2027-04': ['2027-04-01 Rent', '2027-04-30 Loan']},
  });
  expect(EXPENSE).toMatchObject({totalCents: 1_000, leftCents: 3_000});
  expect(firstDay).toBe('2027-02-28');
});

describe('later', () => {
  test('lists quarterly and yearly bills up to 12 months ahead once, soonest first', () => {
    const {EXPENSE} = answersOn('2026-10-15', [
      {name: 'Insurance', cadence: 'YEARLY', after: ['2027-09-10']},
      {name: 'Licence', cadence: 'YEARLY', paid: ['2026-10-02'], after: ['2027-10-02']},
      {name: 'Water', cadence: 'QUARTERLY', paid: ['2026-10-01'], after: ['2027-01-01']},
      {name: 'Tax', cadence: 'QUARTERLY', next: ['2026-11-20']},
      {name: 'Fund', cadence: 'QUARTERLY', due: ['2026-10-20']},
    ]);
    expect(shown(EXPENSE).later).toEqual({
      '2026-11': ['2026-11-20 Tax'],
      '2027-01': ['2027-01-01 Water'],
      '2027-09': ['2027-09-10 Insurance'],
    });
    expect(EXPENSE.later.map(({cents}) => cents)).toEqual([1_000, null, null]);
  });
});

test('income and bills keep their own figures, and ended, unconverted and just hidden ones count in none', () => {
  const {EXPENSE, INCOME} = answersOn('2026-10-15', [
    {name: 'Salary', direction: 'INCOME', price: '2500.00', due: ['2026-10-25']},
    {name: 'Gym', due: ['2026-10-20']},
    {name: 'Hosting', price: null, due: ['2026-10-20'], next: ['2026-11-20']},
    {name: 'Old plan', status: 'ENDED', after: ['2026-10-18']},
    {name: 'Transfer', hidden: true, after: ['2026-10-19']},
  ]);
  expect(shown(EXPENSE)).toMatchObject({
    coming: ['2026-10-20 Gym', '2026-10-20 Hosting'],
    later: {'2026-11': ['2026-11-20 Hosting']},
  });
  expect(EXPENSE).toMatchObject({totalCents: 1_000, leftCents: 1_000, unconverted: 1});
  expect(shown(INCOME).coming).toEqual(['2026-10-25 Salary']);
  expect(INCOME).toMatchObject({totalCents: 250_000, leftCents: 250_000, unconverted: 0});
});

describe('a payment hidden or counted again in the saved list', () => {
  const TODAY = '2026-10-15';
  const read = (hidden: boolean) =>
    readOn(TODAY, [
      {name: 'Gym', due: ['2026-10-20'], next: ['2026-11-20']},
      {name: 'Phone', hidden, late: ['2026-10-08'], due: ['2026-10-28'], next: ['2026-11-08']},
      {name: 'Hosting', price: null, due: ['2026-10-20'], next: ['2026-11-20']},
    ]).lists;
  const phoneIn = ({expenses}: RecurringSeriesLists) =>
    expenses.series.find(({name}) => name === 'Phone')!;

  test.each([
    {name: 'hidden', hidden: true},
    {name: 'counted again', hidden: false},
  ])('$name leaves the list as the server would answer it', ({hidden}) => {
    const months = phoneIn(read(false));
    expect(withHidden(read(!hidden), 'Phone', hidden, months)).toEqual(read(hidden));
  });

  test('counted again without known days leaves its kind updating', () => {
    const lists = withHidden(read(true), 'Phone', false, phoneIn(read(true)));
    const {EXPENSE, INCOME} = scheduleOf(lists, TODAY, []);
    expect(EXPENSE.isUpdating).toBe(true);
    expect(INCOME.isUpdating).toBe(false);
  });

  test('counted again after it ended owes nothing', () => {
    const [ended] = readOn(TODAY, [{name: 'Phone', hidden: true, status: 'ENDED'}]).lists.expenses
      .series;
    const lists = read(true);
    const {expenses} = lists;
    const withEnded = {...lists, expenses: {...expenses, series: [ended]}};
    const shown = withHidden(withEnded, 'Phone', false, phoneIn(read(false)));
    expect(shown.expenses).toEqual({...withEnded.expenses, series: [{...ended, hidden: false}]});
  });
});

test('the late, waiting and due payments of this month add up to what is left to pay', () => {
  const {EXPENSE} = answersOn('2026-10-15', [
    {name: 'Phone', price: '9.99', late: ['2026-10-08'], next: ['2026-11-08']},
    {name: 'Water', price: '30.10', due: ['2026-10-14'], next: ['2026-11-14']},
    {name: 'Box', price: '42.50', cadence: 'WEEKLY', due: ['2026-10-21', '2026-10-28']},
  ]);
  const {late, waiting, coming, leftCents} = EXPENSE;
  const dueThisMonth = coming.filter(({date}) => date < '2026-11-01');
  expect(sumCents([...late, ...waiting, ...dueThisMonth])).toBe(leftCents);
});
