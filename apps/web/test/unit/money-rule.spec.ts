import tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';
import {describe, test} from 'vitest';

import money from '../../eslint-rules/money.js';

RuleTester.describe = (name: string, body: () => void) => describe(name, body);
RuleTester.it = (name: string, body: () => void) => test(name, body);
RuleTester.itOnly = (name: string, body: () => void) => test.only(name, body);

const ruleTester = new RuleTester({
  languageOptions: {parser: tsParser, parserOptions: {ecmaFeatures: {jsx: true}}},
});
const errors = [{messageId: 'formatter'}];

ruleTester.run('money/formatters', money.rules.formatters, {
  valid: [
    {name: 'the shared formatter', code: `formatMoney(row.amount, row.currency);`},
    {
      name: 'a count',
      code: `new Intl.NumberFormat(undefined, {maximumFractionDigits: 1}).format(5);`,
    },
    {name: 'a style of an element', code: `const a = <p style={{color: 'currentColor'}} />;`},
    {name: 'a size with one decimal', code: `megabytes.toFixed(1);`},
  ],
  invalid: [
    {
      name: 'a currency formatter of its own',
      code: `new Intl.NumberFormat(undefined, {style: 'currency', currency}).format(amount);`,
      errors,
    },
    {
      name: 'a number written as money',
      code: `amount.toLocaleString('en', {style: 'currency', currency: 'EUR'});`,
      errors,
    },
    {name: 'two decimals beside a currency', code: '`${amount.toFixed(2)} ${currency}`;', errors},
  ],
});
