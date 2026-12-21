import {expect, test} from 'vitest';

import {
  AMOUNT_FILTER_PRESETS,
  amountFilterLabel,
  toAmountBound,
} from '../../src/features/banking/utils/amount-filter';

const presetsHolding = (amount: number) =>
  AMOUNT_FILTER_PRESETS.filter(
    ({range: {min, max}}) =>
      (min === undefined || amount >= Number(min)) && (max === undefined || amount <= Number(max)),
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
  expect(toAmountBound('25')).toBe('25');
  expect(toAmountBound('.5')).toBe('0.5');
  expect(toAmountBound('25.')).toBe('25');
  expect(toAmountBound('25,50')).toBe('25.5');
  expect(toAmountBound('')).toBeUndefined();
  expect(toAmountBound('   ')).toBeUndefined();
  expect(toAmountBound('.')).toBeNull();
  expect(toAmountBound('ten')).toBeNull();
});

test('a range typed in an address with cents is named by the quick range it equals', () => {
  expect(amountFilterLabel({min: '100.010'}, 'EUR')).toBe('Over €100');
  expect(amountFilterLabel({min: '10.00', max: '100'}, 'EUR')).toBe('€10 – €100');
  expect(amountFilterLabel({min: '10.50'}, 'EUR')).toBe('At least €10.50');
});
