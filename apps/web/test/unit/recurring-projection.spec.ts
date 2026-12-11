// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import type {RecurringSeries} from '@wisp/contracts';

import {projectBills} from '../../src/features/banking/utils/recurring-projection';

const AS_OF = '2026-12-10';

/** A counted bill in euros due on `due` (this month's or next month's dates) at `amount` each. */
const bill = (
  cadence: RecurringSeries['cadence'],
  nextExpectedDate: string,
  amount: string | null,
  extra: Partial<RecurringSeries> = {},
) => {
  const due = (month: string) =>
    nextExpectedDate.startsWith(month) ? [{date: nextExpectedDate, amount, late: false}] : [];
  return {
    direction: 'EXPENSE' as const,
    status: 'ACTIVE' as const,
    hidden: false,
    cadence,
    currency: 'EUR',
    typicalAmount: amount ?? '0.00',
    nextExpectedDate,
    monthlyEquivalent: amount,
    thisMonth: {paid: [], due: due('2026-12')},
    nextMonth: {paid: [], due: due('2027-01')},
    ...extra,
  };
};

const shape = (series: Parameters<typeof projectBills>[0]) =>
  projectBills(series, AS_OF, 'EUR')
    .filter(({count}) => count > 0)
    .map(({month, cents, count, unconverted}) => `${month}: ${cents} × ${count}, ${unconverted}`);

test('the twelve months start with this one, and a monthly bill falls in each', () => {
  const months = projectBills([bill('MONTHLY', '2026-12-20', '45.50')], AS_OF, 'EUR');
  expect(months.map(({month}) => month)).toEqual([
    '2026-12',
    '2027-01',
    '2027-02',
    '2027-03',
    '2027-04',
    '2027-05',
    '2027-06',
    '2027-07',
    '2027-08',
    '2027-09',
    '2027-10',
    '2027-11',
  ]);
  expect(months.every(({cents, count}) => cents === 4550 && count === 1)).toBe(true);
});

test('a varying monthly bill paid this month costs its usual amount in the months ahead', () => {
  expect(
    shape([
      bill('MONTHLY', '2027-01-05', '78.50', {
        amountKind: 'VARIABLE',
        monthlyEquivalent: '160.00',
        thisMonth: {paid: [{date: '2026-12-05', amount: '160.00'}], due: []},
      }),
    ]).slice(0, 3),
  ).toEqual(['2026-12: 16000 × 1, 0', '2027-01: 7850 × 1, 0', '2027-02: 7850 × 1, 0']);
});

test('a quarterly and a yearly bill fall every third and twelfth month at their whole price', () => {
  expect(shape([bill('QUARTERLY', '2027-03-15', '89.99')])).toEqual([
    '2027-03: 8999 × 1, 0',
    '2027-06: 8999 × 1, 0',
    '2027-09: 8999 × 1, 0',
  ]);
  expect(shape([bill('YEARLY', '2027-03-01', '119.99')])).toEqual(['2027-03: 11999 × 1, 0']);
});

test('a bill in another currency with nothing due soon costs its monthly amount over its rhythm', () => {
  expect(
    shape([bill('YEARLY', '2027-05-01', '10.00', {currency: 'USD', typicalAmount: '11.00'})]),
  ).toEqual(['2027-05: 12000 × 1, 0']);
});

test('a weekly bill falls on every week of a month, four or five times', () => {
  const months = projectBills([bill('WEEKLY', '2026-12-14', '52.00')], AS_OF, 'EUR');
  expect(months[0]).toEqual({month: '2026-12', cents: 3 * 5200, count: 3, unconverted: 0});
  expect(months[1]).toEqual({month: '2027-01', cents: 4 * 5200, count: 4, unconverted: 0});
  expect(months.map(({count}) => count)).toEqual([3, 4, 4, 5, 4, 5, 4, 4, 5, 4, 4, 5]);
});

test('a bill expected before this month is still due, so it counts in this month with its next one', () => {
  expect(
    shape([
      bill('MONTHLY', '2026-11-28', '20.00', {
        thisMonth: {
          paid: [],
          due: [
            {date: '2026-11-28', amount: '20.00', late: true},
            {date: '2026-12-28', amount: '20.00', late: false},
          ],
        },
      }),
    ]).slice(0, 2),
  ).toEqual(['2026-12: 4000 × 2, 0', '2027-01: 2000 × 1, 0']);
});

test('this month counts what was paid already, at its own amount', () => {
  expect(
    shape([
      bill('QUARTERLY', '2027-03-03', '93.00', {
        thisMonth: {paid: [{date: '2026-12-03', amount: '90.00'}], due: []},
      }),
    ]).slice(0, 2),
  ).toEqual(['2026-12: 9000 × 1, 0', '2027-03: 9300 × 1, 0']);
});

test('a bill paid early for next month counts in the month it was due, at its own amount', () => {
  expect(
    shape([
      bill('MONTHLY', '2027-02-01', '50.00', {
        thisMonth: {paid: [{date: '2026-12-01', amount: '50.00'}], due: []},
        nextMonth: {paid: [{date: '2026-12-29', amount: '52.00'}], due: []},
      }),
    ]).slice(0, 3),
  ).toEqual(['2026-12: 5000 × 1, 0', '2027-01: 5200 × 1, 0', '2027-02: 5000 × 1, 0']);
});

test('a bill not converted yet counts as a bill without an amount', () => {
  expect(
    shape([
      bill('MONTHLY', '2026-12-20', '10.00'),
      bill('MONTHLY', '2026-12-22', null, {
        currency: 'USD',
        thisMonth: {paid: [{date: '2026-12-02', amount: null}], due: []},
      }),
    ]).slice(0, 2),
  ).toEqual(['2026-12: 1000 × 3, 2', '2027-01: 1000 × 2, 1']);
});

test('income, ended and hidden bills are left out', () => {
  expect(
    shape([
      bill('MONTHLY', '2026-12-20', '900.00', {direction: 'INCOME'}),
      bill('MONTHLY', '2026-12-20', '10.00', {status: 'ENDED'}),
      bill('MONTHLY', '2026-12-20', '10.00', {hidden: true}),
    ]),
  ).toEqual([]);
});
