import {expect, test} from 'vitest';

import {shardSpecs} from '../../scripts/shard-specs.ts';

test('the shards take about the same time and each spec runs in one of them', () => {
  const seconds = {
    'a.spec.ts': 60,
    'b.spec.ts': 50,
    'c.spec.ts': 40,
    'd.spec.ts': 30,
    'e.spec.ts': 20,
    'f.spec.ts': 10,
  };

  expect(shardSpecs(Object.keys(seconds), seconds, 3)).toEqual([
    ['a.spec.ts', 'f.spec.ts'],
    ['b.spec.ts', 'e.spec.ts'],
    ['c.spec.ts', 'd.spec.ts'],
  ]);
});

test('a spec without a measured time runs, and counts as a typical one', () => {
  const seconds = {'a.spec.ts': 50, 'b.spec.ts': 40, 'c.spec.ts': 30, 'removed.spec.ts': 900};

  expect(shardSpecs(['a.spec.ts', 'b.spec.ts', 'c.spec.ts', 'new.spec.ts'], seconds, 2)).toEqual([
    ['a.spec.ts', 'c.spec.ts'],
    ['b.spec.ts', 'new.spec.ts'],
  ]);
});
