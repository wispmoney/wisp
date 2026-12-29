import type {BankTransaction} from '@wisp/contracts';
import {expect, test} from 'vitest';

import {inTotalsLabel, totalsChoices} from '@/features/transactions/utils/details';
import {formatMoney} from '@/utils/money';

const payment = (values: Partial<BankTransaction>) =>
  ({
    amount: '-12.00',
    amountInBaseCurrency: '-12.00',
    currency: 'EUR',
    category: 'GROCERIES',
    ...values,
  }) as BankTransaction;

for (const {what, values, label, detail} of [
  {what: 'money out', values: {}, label: 'Spending', detail: 'Added to your spending'},
  {
    what: 'an amount of zero',
    values: {amount: '0.00', amountInBaseCurrency: '0.00'},
    label: 'No effect',
    detail: `An amount of ${formatMoney(0, 'EUR')} doesn't change your totals.`,
  },
  {
    what: 'an amount of zero without an exchange rate',
    values: {amount: '-0.00', amountInBaseCurrency: null, currency: 'GBP'},
    label: 'No effect',
    detail: `An amount of ${formatMoney(0, 'GBP')} doesn't change your totals.`,
  },
  {
    what: 'money out without an exchange rate',
    values: {amountInBaseCurrency: null},
    label: 'Spending',
    detail: 'Not counted yet',
  },
] as const)
  test(`${what} says how it counts: ${label}, ${detail}`, () => {
    const transaction = payment(values);
    expect(inTotalsLabel(transaction)).toBe(label);
    expect(totalsChoices(transaction)[0]).toEqual({choice: 'counted', label, detail: [detail]});
  });
