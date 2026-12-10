// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';
import type {RecurringSeries} from '@wisp/contracts';

import {projectBills} from '../../src/features/banking/utils/recurring-projection';

const bill = (
  cadence: RecurringSeries['cadence'],
  nextExpectedDate: string,
  monthlyEquivalent: string | null,
  extra: Partial<RecurringSeries> = {},
) => ({
  direction: 'EXPENSE' as const,
  status: 'ACTIVE' as const,
  hidden: false,
  cadence,
  nextExpectedDate,
  monthlyEquivalent,
  thisMonth: {paid: [], due: []},
  ...extra,
});

const AS_OF = '2026-12-10';
/** Each month's bills as "month: cents × count", for the months that have any. */
const shape = (series: Parameters<typeof projectBills>[0]) =>
  projectBills(series, AS_OF)
    .filter(({count}) => count > 0)
    .map(({month, cents, count}) => `${month}: ${cents} × ${count}`);

test('the twelve months start with this one, and a monthly bill falls in each', () => {
  const months = projectBills([bill('MONTHLY', '2026-12-20', '45.50')], AS_OF);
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

test('a quarterly and a yearly bill fall every third and twelfth month at their whole price', () => {
  expect(shape([bill('QUARTERLY', '2027-01-15', '30.00')])).toEqual([
    '2027-01: 9000 × 1',
    '2027-04: 9000 × 1',
    '2027-07: 9000 × 1',
    '2027-10: 9000 × 1',
  ]);
  expect(shape([bill('YEARLY', '2027-03-01', '10.00')])).toEqual(['2027-03: 12000 × 1']);
});

test('a weekly bill falls on every week of a month, four or five times', () => {
  // €52 a week is €225.33 a month.
  const months = projectBills([bill('WEEKLY', '2026-12-14', '225.33')], AS_OF);
  expect(months[0]).toEqual({month: '2026-12', cents: 3 * 5200, count: 3});
  expect(months[1]).toEqual({month: '2027-01', cents: 4 * 5200, count: 4});
  expect(months.map(({count}) => count)).toEqual([3, 4, 4, 5, 4, 5, 4, 4, 5, 4, 4, 5]);
});

test('a bill expected before this month is still due, so it counts in this month with its next one', () => {
  expect(shape([bill('MONTHLY', '2026-11-28', '20.00')]).slice(0, 2)).toEqual([
    '2026-12: 4000 × 2',
    '2027-01: 2000 × 1',
  ]);
});

test('this month counts what was paid already, at its own amount', () => {
  expect(
    shape([
      bill('QUARTERLY', '2027-03-03', '31.00', {
        thisMonth: {paid: [{date: '2026-12-03', amount: '90.00'}], due: []},
      }),
    ]).slice(0, 2),
  ).toEqual(['2026-12: 9000 × 1', '2027-03: 9300 × 1']);
});

test('income, ended, hidden and still-converting bills are left out', () => {
  expect(
    shape([
      bill('MONTHLY', '2026-12-20', '900.00', {direction: 'INCOME'}),
      bill('MONTHLY', '2026-12-20', '10.00', {status: 'ENDED'}),
      bill('MONTHLY', '2026-12-20', '10.00', {hidden: true}),
      bill('MONTHLY', '2026-12-20', null),
    ]),
  ).toEqual([]);
});
