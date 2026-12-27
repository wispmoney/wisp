import {searchedAmount} from '@wisp/contracts';
import {afterEach, beforeEach, describe, expect, test, vi} from 'vitest';

const PRINTED = [
  ['fr-FR', 'EUR'],
  ['fr-FR', 'USD'],
  ['sv-SE', 'EUR'],
  ['sv-SE', 'SEK'],
  ['de-CH', 'EUR'],
  ['de-CH', 'CHF'],
  ['de-AT', 'EUR'],
  ['de-DE', 'CHF'],
  ['nl-NL', 'EUR'],
  ['en-GB', 'CHF'],
  ['en-GB', 'USD'],
  ['da-DK', 'DKK'],
  ['pl-PL', 'PLN'],
  ['cs-CZ', 'CZK'],
  ['hu-HU', 'HUF'],
  ['ro-RO', 'RON'],
] as const;

describe.each(PRINTED)('an amount as the lists print it in %s, in %s', (locale, currency) => {
  const NumberFormat = Intl.NumberFormat;

  beforeEach(() => {
    vi.resetModules();
    vi.spyOn(Intl, 'NumberFormat').mockImplementation(function (_, options) {
      return new NumberFormat(locale, options);
    });
  });
  afterEach(() => vi.restoreAllMocks());

  test('is read back, in and out', async () => {
    const {signedAmount} = await import('../../src/utils/format-currency');
    for (const amount of [-1234567, -12500, 2500, -12])
      expect([signedAmount(amount, currency), read(signedAmount(amount, currency))]).toEqual([
        signedAmount(amount, currency),
        Math.abs(amount),
      ]);
  });
});

const read = (text: string) => {
  const amount = searchedAmount(text);
  return amount === null ? null : Number(amount);
};

test.each([
  ['2 500,00', 2500],
  ['2\u202f500,5', 2500.5],
  ["2'500.00", 2500],
  ['2’500.00', 2500],
  ['€ -12,50', 12.5],
  ['EUR 12.50', 12.5],
  ['12.50 EUR', 12.5],
  ['1.234', 1234],
])('%s is an amount', (text, amount) => {
  expect(read(text)).toBe(amount);
});

test.each([
  '12 50',
  '2 50',
  '2 5000',
  "2'50",
  '2 500,000',
  '2,500 000',
  "2 500'000",
  '0 500',
  '1,23,456',
  'Visa 1234',
  'ING 1234',
  'Example Shop 12',
  '26-12-2025',
  '26 12 2025',
  '26 Dec',
  '26-12',
  '3 for 2',
  '3 pens',
  '+-12',
  '12-',
  'EUR',
  '',
])('"%s" is no amount', (text) => {
  expect(searchedAmount(text)).toBeNull();
});
