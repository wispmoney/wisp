import {expect, test} from 'vitest';

import {bankInitials, markLetter} from '../../src/features/banking/utils/mark-letter';

test.each([
  ['example Market', 'E'],
  ['* 7-example', '7'],
  ['“élan” studio', 'É'],
  ['ßample', 'S'],
  ['Ωmega', 'Ω'],
  ['🏦 example', 'E'],
  ['नि example', 'नि'],
  ['***', null],
  ['', null],
])('a merchant called %j is marked with %j', (name, letter) => {
  expect(markLetter(name)).toBe(letter);
});

test.each([
  ['Example Savings Bank', 'ES'],
  ['example', 'E'],
  ['N26', 'N'],
  ['🏦 Example Bank', 'EB'],
  ['Example & Sons', 'ES'],
  ['🏦', null],
])('a bank called %j without a logo shows %j', (name, initials) => {
  expect(bankInitials(name)).toBe(initials);
});
