import {expect, test} from 'vitest';

import {listsDiffer} from '../../src/utils/knowledge';

test('two lists differ when either lacks what the other names, in any order', () => {
  expect(listsDiffer(['a', 'b'], ['b', 'a'])).toBe(false);
  expect(listsDiffer(['a'], ['a', 'b'])).toBe(true);
  expect(listsDiffer(['a', 'b'], ['a'])).toBe(true);
});
