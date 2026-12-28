import {afterEach, expect, test, vi} from 'vitest';

import {axisLabels} from '../../src/components/charts/value-scale';
import {amountFilterLabel} from '../../src/features/banking/utils/amount-filter';
import {smallCents} from '../../src/utils/figure-text';
import {
  amountParts,
  formatCurrency,
  netAmount,
  signedAmount,
  signedAmountInFile,
} from '../../src/utils/format-currency';
import {areAmountsHidden} from '../../src/utils/hidden-amounts';
import {
  formatAxisMoney,
  formatCompactMoney,
  formatMoney,
  formatMoneyWithCode,
  formatWholeMoney,
} from '../../src/utils/money';
import {hideAmounts} from './amounts-switch';

afterEach(() => hideAmounts(false));

test('every amount becomes the same mask in its currency, whatever its size', () => {
  const written = (amount: number) => [
    formatCurrency(amount, 'EUR'),
    netAmount(amount, 'EUR'),
    formatMoney(amount, 'EUR'),
    formatWholeMoney(amount, 'EUR'),
    formatCompactMoney(amount, 'EUR'),
    formatAxisMoney(amount, 'EUR'),
    amountParts(amount, 'EUR').whole,
    smallCents(amount, 'EUR').text,
  ];
  expect(written(-1234.5)).toContain('-€1,234.50');
  hideAmounts(true);
  for (const amount of [-1234.5, 0, 7, 98_765_432.1])
    expect(new Set(written(amount))).toEqual(new Set(['€••••']));
  expect([1234.5, -1234.5, 0, -0.001].map((amount) => signedAmount(amount, 'EUR'))).toEqual([
    '+€••••',
    '-€••••',
    '€••••',
    '€••••',
  ]);
  expect(formatCurrency(12, 'SEK')).toBe('SEK\u00a0••••');
  expect(formatMoney(12, null)).toBe('••••');
  expect(formatMoneyWithCode('12.5', 'USD')).toBe('•••• USD');
  expect(signedAmountInFile(12.5, 'EUR')).toBe('+€12.50');
  hideAmounts(false);
  expect(formatCurrency(12, 'EUR')).toBe('€12.00');
});

test('a chart hides its amounts and keeps its counts', () => {
  hideAmounts(true);
  expect(axisLabels([0, 50_000, 100_000], 'EUR', false)).toEqual(['€••••', '€••••', '€••••']);
  expect(axisLabels([0, 500, 1000], null, false)).toEqual(['0', '500', '1k']);
});

test('the amount filter names the bound the person typed', () => {
  hideAmounts(true);
  expect(amountFilterLabel({min: '50'}, 'EUR')).toBe('At least €50');
  expect(amountFilterLabel({min: '1250.50', max: '2000'}, null)).toBe('1,250.50 – 2,000');
});

test('a refused write leaves the choice as it was', () => {
  const refused = vi.spyOn(localStorage, 'setItem').mockImplementation(() => {
    throw new Error('Refused');
  });
  hideAmounts(true);
  expect(areAmountsHidden()).toBe(false);
  refused.mockRestore();
});
