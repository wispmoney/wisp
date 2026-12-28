import tsParser from '@typescript-eslint/parser';
import {ESLint, Linter, RuleTester} from 'eslint';
import {readdirSync} from 'node:fs';
import {resolve} from 'node:path';
import {describe, expect, test} from 'vitest';

import money from '../../eslint-rules/money.js';
import config from '../../eslint.config.js';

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
  const linter = new Linter();
  const scope = config.flatMap(({rules, ...entry}) => {
    const formatters = rules?.['money/formatters'];
    if (formatters !== undefined) return {...entry, rules: {'money/formatters': formatters}};
    return !rules && entry.ignores && !entry.files && !entry.plugins ? entry : [];
  });
  const reportsIn = (filename: string) =>
    linter
      .verify("amount.toLocaleString('en', {style: 'currency'});", scope, {
        filename: resolve(filename),
      })
      .map(({ruleId}) => ruleId);
  const folders = ['src', 'src/features'].flatMap((parent) =>
    readdirSync(parent, {withFileTypes: true})
      .filter((entry) => entry.isDirectory())
      .map(({name}) => `${parent}/${name}`),
  );
  for (const folder of folders.filter((name) => name !== 'src/catalogue'))
    for (const path of [`${folder}/example.ts`, `${folder}/components/example.tsx`])
      expect(reportsIn(path), path).toEqual(['money/formatters']);
  for (const path of [
    'src/utils/money.ts',
    'src/utils/format-currency.ts',
    'src/catalogue/recurring-parts.tsx',
  ])
    expect(reportsIn(path), path).not.toContain('money/formatters');
});

const TYPED = `
  import type {MerchantGroupListItem, RecurringSeries, Tag} from '@wisp/contracts';
  import {realText, withoutIbans} from '@/utils/account-numbers';
  declare const merchant: MerchantGroupListItem | undefined;
  declare const series: RecurringSeries;
  declare const tag: Tag;
`;

test("a name or the bank's text is read only through the function that hides account numbers, or as the real text", async () => {
  const eslint = new ESLint({
    ruleFilter: ({ruleId}) => ruleId === 'money/personal-text',
    // typescript-eslint: in CI it takes the types from the file on disk instead of the given code.
    overrideConfig: {
      languageOptions: {parserOptions: {disallowAutomaticSingleRunInference: true}},
    },
  });
  const reportsIn = async (code: string) => {
    const [{messages}] = await eslint.lintText(`${TYPED}\n${code}`, {
      filePath: 'src/utils/account-numbers.ts',
    });
    return messages.filter(({ruleId}) => ruleId === 'money/personal-text').length;
  };
  for (const code of [
    'export const shown = withoutIbans(series.name);',
    "export const shown = withoutIbans(merchant?.name ?? '');",
    'export const key = realText(series.name).toLowerCase();',
    'export const isSame = series.name === merchant?.name;',
    'export const shown = tag.name;',
    "export const shown = new Error('Example').name;",
  ])
    expect(await reportsIn(code), code).toBe(0);
  for (const code of [
    'export const shown = `Linked with ${series.continuation!.previousName}`;',
    "export const shown = merchant?.name ?? 'One merchant';",
    'export const {name} = series;',
    'export const nameOf = ({name}: RecurringSeries) => name;',
    'export const title = series.name.trim();',
  ])
    expect(await reportsIn(code), code).toBe(1);
}, 60_000);
