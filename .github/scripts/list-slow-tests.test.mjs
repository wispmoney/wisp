import assert from 'node:assert/strict';
import {test} from 'node:test';

import {annotations, slowTests, summary} from './list-slow-tests.mjs';

const result = (retry, status, duration) => ({retry, status, duration});
const spec = (title, line, tests) => ({title, file: 'e2e/example.spec.ts', line, tests});
const run = (projectName, timeout, ...results) => ({projectName, timeout, results});

const report = {
  suites: [
    {
      title: 'e2e/example.spec.ts',
      file: 'e2e/example.spec.ts',
      specs: [
        spec('saves a note', 3, [run('webkit', 10000, result(0, 'passed', 6900))]),
        spec('filters rows', 6, [run('chromium', 10000, result(0, 'passed', 6100))]),
        spec('opens the panel', 9, [run('chromium', 10000, result(0, 'passed', 5900))]),
        spec('sorts by date', 12, [run('chromium', 10000, result(0, 'passed', 6000))]),
        spec('connects a bank', 15, [
          run('webkit', 10000, result(0, 'timedOut', 10000), result(1, 'passed', 9000)),
        ]),
        spec('fails on its first try', 21, [run('chromium', 10000, result(0, 'failed', 8000))]),
      ],
      suites: [
        {
          title: 'Settings',
          file: 'e2e/example.spec.ts',
          specs: [
            spec('lays out every page', 30, [
              run('chromium', 40000, result(0, 'passed', 20000)),
              run('webkit', 40000, result(0, 'passed', 26000)),
            ]),
          ],
        },
      ],
    },
  ],
};

test('lists first tries that passed in more than 60% of their own time limit, slowest share first', () => {
  assert.deepEqual(slowTests(report), [
    {
      spec: 'e2e/example.spec.ts:3',
      title: 'saves a note',
      project: 'webkit',
      duration: 6900,
      timeout: 10000,
    },
    {
      spec: 'e2e/example.spec.ts:30',
      title: 'Settings › lays out every page',
      project: 'webkit',
      duration: 26000,
      timeout: 40000,
    },
    {
      spec: 'e2e/example.spec.ts:6',
      title: 'filters rows',
      project: 'chromium',
      duration: 6100,
      timeout: 10000,
    },
  ]);
});

test('the summary tables each slow test with its duration and limit', () => {
  const rows = [
    {
      spec: 'e2e/example.spec.ts:3',
      title: 'saves | a note',
      project: 'webkit',
      duration: 6100,
      timeout: 10000,
    },
  ];
  assert.equal(
    summary(rows),
    [
      '### 1 slow test',
      '',
      'Its first try passed but used more than 60% of its time limit.',
      '',
      '| Spec | Test | Project | Duration | Limit |',
      '| --- | --- | --- | --- | --- |',
      '| e2e/example.spec.ts:3 | saves \\| a note | webkit | 6.1s | 10.0s |',
      '',
    ].join('\n'),
  );
  assert.equal(summary([]), 'No slow tests.\n');
});

test('up to ten slow tests, each becomes one warning annotation', () => {
  const rows = [
    {
      spec: 'e2e/example.spec.ts:3',
      title: 'saves 100% of a note',
      project: 'webkit',
      duration: 6100,
      timeout: 10000,
    },
  ];
  assert.equal(
    annotations(rows),
    '::warning title=Slow web test::e2e/example.spec.ts:3 saves 100%25 of a note in webkit took 6.1s of its 10.0s limit\n',
  );
});

test('past ten slow tests, the slowest nine are warnings and one warning counts the rest', () => {
  const rows = Array.from({length: 12}, (_, index) => ({
    spec: `e2e/example.spec.ts:${index + 1}`,
    title: 'saves a note',
    project: 'webkit',
    duration: 9000 - index * 100,
    timeout: 10000,
  }));
  const warnings = annotations(rows).trimEnd().split('\n');
  assert.equal(warnings.length, 10);
  assert.match(warnings[8], /example\.spec\.ts:9 saves a note in webkit took 8\.2s/);
  assert.equal(
    warnings[9],
    '::warning title=Slow web test::3 more slow tests are listed in the job summary',
  );
  const tenWarnings = annotations(rows.slice(0, 10)).trimEnd().split('\n');
  assert.equal(tenWarnings.length, 10);
  assert.match(tenWarnings[9], /example\.spec\.ts:10 saves a note in webkit/);
});
