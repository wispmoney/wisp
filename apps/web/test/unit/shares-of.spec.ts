import {expect, test} from 'vitest';

import {sharesOf} from '../../src/utils/shares-of';

const rounded = (shares: number[]) => shares.map((share) => Number(share.toFixed(3)));

test('each size takes its share of the filled part', () => {
  expect(rounded(sharesOf([60, 40], 1))).toEqual([0.6, 0.4]);
  expect(rounded(sharesOf([60, 40], 0.5))).toEqual([0.3, 0.2]);
  expect(rounded(sharesOf([10, 0], 1))).toEqual([1, 0]);
});

test('a size too small to see gets the smallest share, taken from the larger ones by their size', () => {
  const shares = sharesOf([700, 297, 3], 1);
  expect(shares[2]).toBe(0.02);
  expect(shares[0] / shares[1]).toBeCloseTo(700 / 297);
  expect(shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1);
});

test('with a filled part shorter than the smallest shares together, each size still shows', () => {
  expect(rounded(sharesOf([9, 1, 1], 0.01))).toEqual([0.02, 0.02, 0.02]);
});
