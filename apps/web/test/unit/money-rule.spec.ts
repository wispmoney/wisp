import tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';
import {readdirSync} from 'node:fs';
import {dirname} from 'node:path';
import {describe, expect, test} from 'vitest';

import money from '../../eslint-rules/money.js';
import {reportsOf, typedReports} from './app-lint-config';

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
    {name: 'an amount to send', code: `send({amount: centsToDecimal(cents)});`},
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
    {
      name: 'an amount to send, written in a text',
      code: '`${centsToDecimal(cents)} ${currency}`;',
      errors,
    },
    {
      name: 'an amount to send, drawn',
      code: `const a = <p>{centsToDecimal(cents)}</p>;`,
      errors,
    },
    {name: 'two decimals beside a currency', code: '`${amount.toFixed(2)} ${currency}`;', errors},
  ],
});

test('the rule covers the source, except the formatters and the sample data', () => {
  const code = "amount.toLocaleString('en', {style: 'currency'});";
  const reportsIn = (path: string) => reportsOf('money/formatters', code, path);
  const folders = new Set(
    readdirSync('src', {recursive: true, encoding: 'utf8'})
      .filter((file) => /^(?!catalogue\/).*\.tsx?$/.test(file))
      .map((file) => dirname(`src/${file}`)),
  );
  for (const folder of folders)
    for (const name of ['example.ts', 'example.tsx'])
      expect(reportsIn(`${folder}/${name}`), `${folder}/${name}`).toBe(1);
  for (const path of [
    'src/utils/money.ts',
    'src/utils/format-currency.ts',
    'src/catalogue/recurring-parts.tsx',
  ])
    expect(reportsIn(path), path).toBe(0);
});

const TYPED = `
  import type {MerchantGroupListItem, RecurringSeries, Tag} from '@wisp/contracts';
  import {realText, withoutIbans} from '@/utils/account-numbers';
  declare const merchant: MerchantGroupListItem | undefined;
  declare const series: RecurringSeries;
  declare const tag: Tag;
`;
const HIDDEN_OR_NOT_PERSONAL = [
  'export const shown = withoutIbans(series.name);',
  "export const shown = withoutIbans(merchant?.name ?? '');",
  'export const key = realText(series.name).toLowerCase();',
  'export const isSame = series.name === merchant?.name;',
  'export const shown = tag.name;',
  "export const shown = new Error('Example').name;",
];
const SHOWN_AS_IT_IS = [
  'export const shown = `Linked with ${series.continuation!.previousName}`;',
  "export const shown = merchant?.name ?? 'One merchant';",
  'export const {name} = series;',
  'export const nameOf = ({name}: RecurringSeries) => name;',
  'export const title = series.name.trim();',
];

test("a name or the bank's text is read only through the function that hides account numbers, or as the real text", () => {
  const reportsIn = typedReports(
    'money/personal-text',
    [...HIDDEN_OR_NOT_PERSONAL, ...SHOWN_AS_IT_IS].map((code) => TYPED + code),
  );
  for (const code of HIDDEN_OR_NOT_PERSONAL) expect(reportsIn(TYPED + code), code).toBe(0);
  for (const code of SHOWN_AS_IT_IS) expect(reportsIn(TYPED + code), code).toBe(1);
});
