// A pure module's contract: no page, so this uses Playwright's own `test` rather than the app fixtures.
import {expect, test} from '@playwright/test';

import {AMOUNT_FILTER_PRESETS, toAmountBound} from '../../src/features/banking/utils/amount-filter';

const presetsHolding = (amount: number) =>
  AMOUNT_FILTER_PRESETS.filter(
    ({range: {min, max}}) =>
      (min === undefined || amount >= min) && (max === undefined || amount <= max),
  ).map(({id}) => id);

test('every amount falls in exactly one quick range, counting both ends of each', () => {
  expect(presetsHolding(0.01)).toEqual(['under']);
  expect(presetsHolding(9.99)).toEqual(['under']);
  expect(presetsHolding(10)).toEqual(['between']);
  expect(presetsHolding(100)).toEqual(['between']);
  expect(presetsHolding(100.01)).toEqual(['over']);
  expect(presetsHolding(5000)).toEqual(['over']);
});

test('a typed bound reads as an amount, with a decimal point leading or ending it, and an empty field is no bound', () => {
  expect(toAmountBound('25')).toBe(25);
  expect(toAmountBound('.5')).toBe(0.5);
  expect(toAmountBound('25.')).toBe(25);
  expect(toAmountBound('25,50')).toBe(25.5);
  expect(toAmountBound('')).toBeUndefined();
  expect(toAmountBound('   ')).toBeUndefined();
  expect(toAmountBound('.')).toBeNull();
  expect(toAmountBound('ten')).toBeNull();
});
