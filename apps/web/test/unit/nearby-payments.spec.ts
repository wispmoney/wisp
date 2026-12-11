// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';

import {groupTotal, nearbyPayments} from '../../src/features/banking/utils/nearby-payments';

const row = (id: string, date: string) => ({id, date});
// As the API answers: up to the day newest first, and from the day oldest day first with a day's rows newest first.
const upTo = [
  row('c2', '2026-10-12'),
  row('c1', '2026-10-12'),
  row('b', '2026-09-30'),
  row('a', '2026-09-01'),
];
const from = [
  row('c2', '2026-10-12'),
  row('c1', '2026-10-12'),
  row('d', '2026-11-03'),
  row('e', '2026-12-01'),
];

test('a payment shows with the newer one above it and the older one below, newest first', () => {
  expect(nearbyPayments(upTo, from, 'c1').shown.map((payment) => payment.id)).toEqual([
    'c2',
    'c1',
    'b',
  ]);
  expect(nearbyPayments(upTo, from, 'b').shown.map((payment) => payment.id)).toEqual([
    'c1',
    'b',
    'a',
  ]);
});

test('the payment under the last one shown comes along, so the last row has one to be said against', () => {
  expect(nearbyPayments(upTo, from, 'c1').below?.id).toBe('a');
  expect(nearbyPayments(upTo, from, 'b').below).toBeNull();
});

test('the newest and the oldest payment show with the two payments next to them', () => {
  expect(nearbyPayments(upTo, from, 'e').shown.map((payment) => payment.id)).toEqual([
    'e',
    'd',
    'c2',
  ]);
  expect(nearbyPayments(upTo, from, 'a').shown.map((payment) => payment.id)).toEqual([
    'c1',
    'b',
    'a',
  ]);
});

test('a group of two shows both payments', () => {
  const two = [row('y', '2026-10-14'), row('x', '2026-10-12')];
  expect(nearbyPayments(two.slice(1), two, 'x').shown.map((payment) => payment.id)).toEqual([
    'y',
    'x',
  ]);
});

test('a payment missing from both pages shows no neighbours', () => {
  expect(nearbyPayments(upTo, from, 'z')).toEqual({shown: [], below: null});
});

test('the group total counts the open payment’s day once, and is unknown when a page holds only that day', () => {
  expect(
    groupTotal({transactions: upTo, total: 4}, {transactions: from, total: 4}, '2026-10-12', 5),
  ).toBe(6);
  const crowded = Array.from({length: 5}, (_, index) => row(`x${index}`, '2026-10-12'));
  expect(
    groupTotal(
      {transactions: crowded, total: 9},
      {transactions: crowded, total: 7},
      '2026-10-12',
      5,
    ),
  ).toBeNull();
});
