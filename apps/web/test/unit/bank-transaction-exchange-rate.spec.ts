import {expect, test} from 'vitest';

import {formatBankTransactionExchangeRate} from '../../src/features/banking/utils/formatters';

for (const {name, rate, unit, currency, instructed, expected} of [
  {
    name: 'small rates',
    rate: '0.000035891234',
    unit: 'VND',
    currency: 'EUR',
    instructed: null,
    expected: '1 VND ≈ 0.000035891 EUR',
  },
  {
    name: 'whole rates',
    rate: '1.000000000000000000',
    unit: 'EUR',
    currency: 'USD',
    instructed: null,
    expected: '1 EUR ≈ 1 USD',
  },
  {
    name: 'instructed currency',
    rate: '1.46812345',
    unit: 'EUR',
    currency: 'EUR',
    instructed: 'CAD',
    expected: '1 EUR ≈ 1.4681 CAD',
  },
  {
    name: 'unknown unit',
    rate: '1.14987654321',
    unit: null,
    currency: 'USD',
    instructed: null,
    expected: null,
  },
  {
    name: 'unknown quote',
    rate: '1.200000',
    unit: 'EUR',
    currency: 'EUR',
    instructed: null,
    expected: null,
  },
  {name: 'missing rate', rate: null, unit: null, currency: 'EUR', instructed: null, expected: null},
]) {
  test(`formats exchange quotes with ${name}`, () => {
    expect(
      formatBankTransactionExchangeRate({
        exchangeRate: rate,
        exchangeRateUnitCurrency: unit,
        currency,
        instructedCurrency: instructed,
        currencyExchangeCounterpart: null,
      }),
    ).toBe(expected);
  });
}
