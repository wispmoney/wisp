import {describe, expect, it} from 'vitest';

import {authenticatorCode, backupCode} from '@/utils/login-code';

describe('login codes', () => {
  it.each([
    ['123456', '123456'],
    ['123 456', '123456'],
    [' 123-456\n', '123456'],
    ['12345678', '123456'],
    ['12a4', '124'],
    ['abc', ''],
  ])('the authenticator code keeps the first six digits of "%s"', (typed, kept) => {
    expect(authenticatorCode(typed)).toBe(kept);
  });

  it.each([
    ['ab12c-3de4f', 'ab12c-3de4f'],
    ['  ab12c 3de4f ', 'ab12c 3de4f'],
    ['a'.repeat(40), 'a'.repeat(32)],
  ])('the backup code keeps its letters and dashes, without outer spaces: "%s"', (typed, kept) => {
    expect(backupCode(typed)).toBe(kept);
  });
});
