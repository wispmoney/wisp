import tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';
import {builtinRules} from 'eslint/use-at-your-own-risk';
import {describe, test} from 'vitest';

import {THEME_SYNTAX} from '../../eslint.config.js';

RuleTester.describe = (name: string, body: () => void) => describe(name, body);
RuleTester.it = (name: string, body: () => void) => test(name, body);
RuleTester.itOnly = (name: string, body: () => void) => test.only(name, body);

const ruleTester = new RuleTester({languageOptions: {parser: tsParser}});
const options = THEME_SYNTAX;

ruleTester.run('theme in tests', builtinRules.get('no-restricted-syntax')!, {
  valid: [
    {name: 'the theme helper', code: "await storeTheme(page, 'dark');", options},
    {
      name: "reading the page's classes",
      code: "document.documentElement.classList.contains('dark');",
      options,
    },
    {name: "another element's classes", code: "row.classList.add('dark');", options},
  ],
  invalid: ['add', 'remove', 'replace', 'toggle'].map((method) => ({
    name: `classList.${method} on the page`,
    code: `await page.evaluate(() => document.documentElement.classList.${method}('dark'));`,
    options,
    errors: 1,
  })),
});
