import {expect, test} from 'vitest';

import {compareLists} from '../../src/utils/knowledge';

test('of two lists, the one that lacks what the other expects is older', () => {
  expect(compareLists({ids: ['a']}, {ids: ['a']})).toMatchObject({differ: false});
  expect(compareLists({ids: ['a']}, {ids: ['a', 'b']})).toEqual({
    isFirstOlder: true,
    isSecondOlder: false,
    differ: true,
  });
  expect(compareLists({ids: ['a', 'b']}, {ids: ['a']})).toEqual({
    isFirstOlder: false,
    isSecondOlder: true,
    differ: true,
  });
  expect(compareLists({ids: ['a']}, {ids: ['a', 'hidden'], expected: ['a']})).toMatchObject({
    differ: false,
  });
});
