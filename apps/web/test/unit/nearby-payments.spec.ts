import {expect, test} from 'vitest';

import {
  countWithLoaded,
  groupTotal,
  nearbyPayments,
} from '../../src/features/banking/utils/nearby-payments';

const row = (id: string, date: string) => ({id, date});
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

const opened = (id: string) => [...upTo, ...from].find((payment) => payment.id === id)!;

test('a payment shows with the newer one above it and the older one below, newest first', () => {
  expect(nearbyPayments(upTo, from, opened('c1')).shown.map((payment) => payment.id)).toEqual([
    'c2',
    'c1',
    'b',
  ]);
  expect(nearbyPayments(upTo, from, opened('b')).shown.map((payment) => payment.id)).toEqual([
    'c1',
    'b',
    'a',
  ]);
});

test('the payment under the last one shown comes along, so the last row has one to be said against', () => {
  expect(nearbyPayments(upTo, from, opened('c1')).below?.id).toBe('a');
  expect(nearbyPayments(upTo, from, opened('b')).below).toBeNull();
});

test('the newest and the oldest payment show with the two payments next to them', () => {
  expect(nearbyPayments(upTo, from, opened('e')).shown.map((payment) => payment.id)).toEqual([
    'e',
    'd',
    'c2',
  ]);
  expect(nearbyPayments(upTo, from, opened('a')).shown.map((payment) => payment.id)).toEqual([
    'c1',
    'b',
    'a',
  ]);
});

test('a group of two shows both payments', () => {
  const two = [row('y', '2026-10-14'), row('x', '2026-10-12')];
  expect(nearbyPayments(two.slice(1), two, two[1]).shown.map((payment) => payment.id)).toEqual([
    'y',
    'x',
  ]);
});

test('a payment missing from both pages stands under the others of its day, with a gap between them', () => {
  const day = Array.from({length: 5}, (_, index) => row(`x${index}`, '2026-10-12'));
  const {shown, below, hasGap} = nearbyPayments(day, day, row('z', '2026-10-12'));
  expect(shown.map(({id}) => id)).toEqual(['x3', 'x4', 'z']);
  expect(below).toBeNull();
  expect(hasGap).toBe(true);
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

test('a group counts at least the payments loaded from it, and an unknown count stays unknown', () => {
  expect(countWithLoaded(1, {total: 1, loaded: 2})).toBe(2);
  expect(countWithLoaded(1, {total: 6, loaded: 5})).toBe(6);
  expect(countWithLoaded(7, {total: 6, loaded: 5})).toBe(7);
  expect(countWithLoaded(undefined, {total: 1, loaded: 1})).toBeNull();
  expect(countWithLoaded(null, {total: null, loaded: 5})).toBeNull();
});
