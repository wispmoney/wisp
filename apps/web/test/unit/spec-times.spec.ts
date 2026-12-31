import {expect, test} from 'vitest';

import {specTimes} from '../../scripts/spec-times.ts';

const report = (homeSeconds: number, retrySeconds: number[] = []) => ({
  suites: [
    {
      title: 'e2e/home/home.spec.ts',
      specs: [{tests: [{results: [{duration: homeSeconds * 1000}]}]}],
      suites: [
        {
          title: 'on a phone',
          specs: [
            {
              tests: [
                {results: [{duration: 4000}]},
                {results: [...retrySeconds, 6].map((seconds) => ({duration: seconds * 1000}))},
              ],
            },
          ],
        },
      ],
    },
    {
      title: 'catalogue/layers.spec.ts',
      specs: [{tests: [{results: [{duration: 9000}]}]}],
    },
  ],
});

test('a spec takes the time of all its tests in all browsers, averaged over the runs', () => {
  expect(specTimes([report(10), report(20)])).toEqual({'test/e2e/home/home.spec.ts': 25});
});

test('only the last try of a retried test counts', () => {
  expect(specTimes([report(10, [10, 10])])).toEqual({'test/e2e/home/home.spec.ts': 20});
});
