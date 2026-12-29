import assert from 'node:assert/strict';
import {test} from 'node:test';

import {cpuSlowdownFor} from './cpu-slowdown.mjs';

test('the CPU slowdown is in proportion to the speed of the machine', () => {
  assert.equal(cpuSlowdownFor(3940), 4);
  assert.equal(cpuSlowdownFor(2407.5), 2.44);
  assert.equal(cpuSlowdownFor(4925), 5);
});

test('an index no CI runner has is refused', () => {
  for (const index of [0, 1969, 5911, Infinity, NaN, undefined])
    assert.throws(() => cpuSlowdownFor(index), RangeError, String(index));
  assert.equal(cpuSlowdownFor(1970), 2);
  assert.equal(cpuSlowdownFor(5910), 6);
});
