import {afterEach, expect, test} from 'vitest';

import {axisLabels} from '../../src/components/charts/value-scale';
import {accountName} from '../../src/features/banking/utils/bank-account-name';
import {smallCents} from '../../src/utils/figure-text';
import {
  amountParts,
  formatCurrency,
  signedAmount,
  signedAmountInFile,
} from '../../src/utils/format-currency';
import {hideAmounts} from '../../src/utils/hidden-amounts';
import {
  formatAxisMoney,
  formatCompactMoney,
  formatMoney,
  formatMoneyWithCode,
  formatWholeMoney,
} from '../../src/utils/money';

afterEach(() => hideAmounts(false));

test('every amount becomes the same mask in its currency, whatever its size or sign', () => {
  const written = (amount: number) => [
    formatCurrency(amount, 'EUR'),
    signedAmount(amount, 'EUR'),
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

test('an account named after its number shows only the last four characters while amounts are hidden', () => {
  const named = (alias: string) =>
    accountName({alias, details: null, name: null, cashAccountType: null});
  hideAmounts(true);
  expect(named('NL91 ABNA 0417 1643 00')).toBe('••4300');
  expect(named('0417164300')).toBe('••4300');
  expect(named('Holiday 2026')).toBe('Holiday 2026');
  hideAmounts(false);
  expect(named('NL91 ABNA 0417 1643 00')).toBe('NL91 ABNA 0417 1643 00');
});
