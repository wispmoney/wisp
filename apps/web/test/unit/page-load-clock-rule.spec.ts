import {test} from '@playwright/test';
import tsParser from '@typescript-eslint/parser';
import {RuleTester} from 'eslint';
import {builtinRules} from 'eslint/use-at-your-own-risk';

import {NO_PAGE_LOAD_SYNTAX} from '../../eslint.config.js';

RuleTester.describe = (name: string, body: () => void) => test.describe(name, body);
RuleTester.it = (name: string, body: () => void) => test(name, body);
RuleTester.itOnly = (name: string, body: () => void) => test.only(name, body);

const ruleTester = new RuleTester({languageOptions: {parser: tsParser}});
const restrictedSyntax = builtinRules.get('no-restricted-syntax')!;
const options = NO_PAGE_LOAD_SYNTAX;

ruleTester.run('page-load clock', restrictedSyntax, {
  valid: [
    {
      name: 'read in an arrow function',
      code: 'export const age = () => Date.now() - savedAt;',
      options,
    },
    {
      name: 'read in a function declaration',
      code: 'export function age() { return Date.now(); }',
      options,
    },
    {
      name: 'read per instance in a class field',
      code: 'export class Timer { startedAt = Date.now(); }',
      options,
    },
  ],
  invalid: [
    {name: 'kept in a module constant', code: 'export const at = Date.now();', options, errors: 1},
    {
      name: 'kept in an object literal',
      code: 'export const at = {now: Date.now()};',
      options,
      errors: 1,
    },
    {name: 'exported as the default', code: 'export default Date.now();', options, errors: 1},
    {
      name: 'kept in a static class field',
      code: 'export class Timer { static loadedAt = Date.now(); }',
      options,
      errors: 1,
    },
    {
      name: 'the navigation entry',
      code: "export const entry = performance.getEntriesByType('navigation');",
      options,
      errors: 1,
    },
  ],
});
