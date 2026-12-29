import {expect, test} from 'vitest';

import {lacksRateFor} from '../../src/features/banking/utils/missing-rates';

test.each([
  [['USD'], 'USD'],
  [['USD', 'GBP', 'USD'], 'USD and GBP'],
  [['ISK', 'USD', 'GBP'], 'ISK, USD and GBP'],
])('names each currency without a rate once: %j', (currencies, named) => {
  expect(lacksRateFor(currencies)).toBe(`because an exchange rate for ${named} is missing`);
});
