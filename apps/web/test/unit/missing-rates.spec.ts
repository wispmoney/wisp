import {expect, test} from 'vitest';

import {lacksRateFor, noRateFor} from '../../src/features/banking/utils/missing-rates';

test.each([
  [['USD'], 'USD'],
  [['USD', 'GBP', 'USD'], 'GBP and USD'],
  [['ISK', 'USD', 'GBP'], 'GBP, ISK and USD'],
])('names each currency without a rate once, by code: %j', (currencies, named) => {
  expect(lacksRateFor(currencies)).toBe(`because an exchange rate for ${named} is missing`);
});

test('a short place names every currency when they fit, else says how many', () => {
  expect(noRateFor(['USD'])).toEqual([{text: 'No rate for USD'}]);
  expect(noRateFor(['UAH', 'ISK', 'UAH', 'GEL'])).toEqual([
    {text: 'No rate for GEL, ISK and UAH'},
    {text: 'No rate for 3 currencies'},
    {text: '3 rates missing'},
  ]);
});
