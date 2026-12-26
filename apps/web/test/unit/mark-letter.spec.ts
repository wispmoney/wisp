import {expect, test} from 'vitest';

import {markLetter} from '../../src/features/banking/utils/mark-letter';

test.each([
  ['example Market', 'E'],
  ['* 7-example', '7'],
  ['“élan” studio', 'É'],
  ['ßample', 'S'],
  ['Ωmega', 'Ω'],
  ['***', null],
  ['', null],
])('a merchant called %j is marked with %j', (name, letter) => {
  expect(markLetter(name)).toBe(letter);
});
