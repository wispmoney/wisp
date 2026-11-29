// Run with: node --test .github/scripts/
import assert from 'node:assert/strict';
import {test} from 'node:test';

import {checkRepo} from './check-repo.mjs';

const synthetic = {
  'apps/api/package.json': JSON.stringify({
    jest: {rootDir: '.', testMatch: ['<rootDir>/src/**/*.spec.ts']},
  }),
  'apps/api/test/jest-e2e.json': JSON.stringify({rootDir: '..', testRegex: '.e2e.spec.ts$'}),
  'apps/api/test/jest-corpus.json': JSON.stringify({
    rootDir: '..',
    testMatch: ['<rootDir>/test/corpus/*.spec.ts'],
  }),
  'apps/api/src/app/example.service.spec.ts': '',
  'apps/api/test/e2e/example.e2e.spec.ts': '',
  'apps/api/test/corpus/example-corpus.spec.ts': '',
  'packages/contracts/package.json': JSON.stringify({name: '@example/contracts', private: true}),
  '.github/workflows/ci.yml': [
    'jobs:',
    '    build:',
    '        steps:',
    '            - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7',
    '            - name: Local',
    '              uses: ./.github/actions/example',
    '',
  ].join('\n'),
};

function run(changes = {}) {
  const files = {...synthetic, ...changes};
  return checkRepo({tracked: Object.keys(files), read: (file) => files[file]}).map(
    ({file, line, message}) => `${file}:${line}: ${message}`,
  );
}

test('accepts specs every Jest config runs, a contracts package without dependencies and pinned actions', () => {
  assert.deepEqual(run(), []);
});

test('reports an API spec no Jest config runs', () => {
  assert.deepEqual(
    run({
      'apps/api/test/e2e/example.spec.ts': '',
      'apps/api/test/utils/example-spec.ts': '',
    }),
    [
      'apps/api/test/e2e/example.spec.ts:0: no API Jest config (unit, E2E or corpus) runs this spec: rename it or extend a config',
      'apps/api/test/utils/example-spec.ts:0: no API Jest config (unit, E2E or corpus) runs this spec: rename it or extend a config',
    ],
  );
});

test('reports a dependency of the contracts package', () => {
  assert.deepEqual(
    run({
      'packages/contracts/package.json': JSON.stringify({
        name: '@example/contracts',
        dependencies: {zod: '^4.0.0'},
      }),
    }),
    [
      'packages/contracts/package.json:0: the contracts package has no dependencies: both apps compile its source without installing it',
    ],
  );
});

test('reports an action used by tag or branch', () => {
  assert.deepEqual(
    run({
      '.github/workflows/release.yml': [
        'steps:',
        '    - uses: actions/checkout@v7',
        "    - uses: 'docker/login-action@main'",
        '    - uses: actions/setup-node@820762786026740c76f36085b0efc47a31fe502 # 39 characters',
        '',
      ].join('\n'),
    }),
    [
      '.github/workflows/release.yml:2: pin `actions/checkout@v7` to a full commit SHA, with its version in a comment',
      '.github/workflows/release.yml:3: pin `docker/login-action@main` to a full commit SHA, with its version in a comment',
      '.github/workflows/release.yml:4: pin `actions/setup-node@820762786026740c76f36085b0efc47a31fe502` to a full commit SHA, with its version in a comment',
    ],
  );
});
