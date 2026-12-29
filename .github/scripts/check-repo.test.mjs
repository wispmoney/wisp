import assert from 'node:assert/strict';
import {test} from 'node:test';

import {checkRepo} from './check-repo.mjs';

const synthetic = {
  'apps/api/test/jest-e2e.json': JSON.stringify({rootDir: '..', testRegex: '.e2e.spec.ts$'}),
  'apps/api/test/jest-mapper-rerun.json': JSON.stringify({
    rootDir: '..',
    testMatch: ['<rootDir>/test/mapper-rerun/*.spec.ts'],
  }),
  'apps/api/src/app/example.service.spec.ts': '',
  'apps/api/test/e2e/example.e2e.spec.ts': '',
  'apps/api/test/mapper-rerun/example.spec.ts': '',
  'packages/contracts/package.json': JSON.stringify({
    name: '@example/contracts',
    private: true,
    peerDependencies: {zod: '^4.6.7'},
  }),
  'apps/api/package.json': JSON.stringify({
    dependencies: {zod: '^4.6.7'},
    jest: {rootDir: '.', testMatch: ['<rootDir>/src/**/*.spec.ts']},
  }),
  'apps/web/package.json': JSON.stringify({dependencies: {zod: '^4.6.7'}}),
  'apps/web/.prettierrc': JSON.stringify({plugins: ['prettier-plugin-tailwindcss']}),
  '.github/workflows/ci.yml': [
    'jobs:',
    '    build:',
    '        steps:',
    '            - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7',
    '',
  ].join('\n'),
};

function run(changes = {}) {
  const files = {...synthetic, ...changes};
  return checkRepo({tracked: Object.keys(files), read: (file) => files[file]}).map(
    ({file, line, message}) => `${file}:${line}: ${message}`,
  );
}

const NOT_RUN = 'no API Jest config (unit, E2E or mapper rerun) runs this spec: rename it or extend a config';

test('accepts specs that a Jest config runs by test pattern or test regex', () => {
  assert.deepEqual(
    run({
      'apps/api/src/app/core/other.spec.ts': '',
      'apps/api/test/e2e/auth/other.e2e.spec.ts': '',
      'apps/api/test/mapper-rerun/other.spec.ts': '',
      'apps/api/src/app/core/inspect-upload.ts': '',
    }),
    [],
  );
});

test('reports an API spec no Jest config runs', () => {
  assert.deepEqual(
    run({
      'apps/api/test/e2e/example.spec.ts': '',
      'apps/api/test/utils/example-spec.ts': '',
    }),
    [`apps/api/test/e2e/example.spec.ts:0: ${NOT_RUN}`, `apps/api/test/utils/example-spec.ts:0: ${NOT_RUN}`],
  );
});

test('reports a spec that a Jest config matches but its ignore patterns leave out', () => {
  assert.deepEqual(
    run({
      'apps/api/package.json': JSON.stringify({
        dependencies: {zod: '^4.6.7'},
        jest: {
          rootDir: '.',
          testMatch: ['<rootDir>/src/**/*.spec.ts'],
          testPathIgnorePatterns: ['<rootDir>/src/experimental/'],
        },
      }),
      'apps/api/test/jest-e2e.json': JSON.stringify({
        rootDir: '..',
        testRegex: '.e2e.spec.ts$',
        testPathIgnorePatterns: ['/fixtures/'],
      }),
      'apps/api/src/experimental/example.spec.ts': '',
      'apps/api/test/e2e/fixtures/example.e2e.spec.ts': '',
      'apps/api/src/app/experimental/kept.spec.ts': '',
    }),
    [
      `apps/api/src/experimental/example.spec.ts:0: ${NOT_RUN}`,
      `apps/api/test/e2e/fixtures/example.e2e.spec.ts:0: ${NOT_RUN}`,
    ],
  );
});

test('accepts a contracts package with development dependencies and zod as its peer at the apps\' version', () => {
  assert.deepEqual(
    run({
      'packages/contracts/package.json': JSON.stringify({
        name: '@example/contracts',
        peerDependencies: {zod: '^4.6.7'},
        devDependencies: {typescript: '^6.0.0'},
      }),
    }),
    [],
  );
});

test('reports a contracts dependency other than zod as a peer', () => {
  const problem =
    'packages/contracts/package.json:0: the contracts package depends only on zod, as a peer: each app supplies its own copy';
  for (const dependencies of [
    {peerDependencies: {zod: '^4.6.7'}, dependencies: {zod: '^4.6.7'}},
    {peerDependencies: {zod: '^4.6.7'}, optionalDependencies: {zod: '^4.6.7'}},
    {peerDependencies: {zod: '^4.6.7', 'date-fns': '^4.0.0'}},
    {peerDependencies: {zod: '^4.6.7'}, bundledDependencies: ['zod']},
    {peerDependencies: {zod: '^4.6.7'}, bundleDependencies: ['zod']},
  ]) {
    assert.deepEqual(
      run({'packages/contracts/package.json': JSON.stringify({name: '@example/contracts', ...dependencies})}),
      [problem],
    );
  }
});

test('reports a zod major version that differs between contracts and either app', () => {
  const problem = (file) =>
    `${file}:0: zod 4 is the contracts package's peer, so the API and the web app use zod 4 too`;
  assert.deepEqual(
    run({'apps/web/package.json': JSON.stringify({dependencies: {zod: '^3.25.76'}})}),
    [problem('apps/web/package.json')],
  );
  assert.deepEqual(
    run({
      'apps/api/package.json': JSON.stringify({
        dependencies: {zod: '^5.0.0'},
        jest: {rootDir: '.', testMatch: ['<rootDir>/src/**/*.spec.ts']},
      }),
    }),
    [problem('apps/api/package.json')],
  );
  assert.deepEqual(run({'apps/web/package.json': JSON.stringify({dependencies: {zod: '^4.7.1'}})}), []);
});

test('accepts actions pinned to a commit SHA and local actions', () => {
  assert.deepEqual(
    run({
      '.github/workflows/release.yml': [
        'steps:',
        '    - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7',
        '    - "uses": actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7',
        '    - name: Local',
        '      uses: ./.github/actions/example',
        '',
      ].join('\n'),
    }),
    [],
  );
});

test('reports an action used by tag or branch', () => {
  const pin = (action) => `pin \`${action}\` to a full commit SHA, with its version in a comment`;
  assert.deepEqual(
    run({
      '.github/workflows/release.yml': [
        'steps:',
        '    - uses: actions/checkout@v7',
        '    - uses: actions/setup-node@820762786026740c76f36085b0efc47a31fe502 # 39 characters',
        "    - 'uses': actions/checkout@v7",
        '    - name: Cache',
        '      uses: actions/cache@main',
        '',
      ].join('\n'),
    }),
    [
      `.github/workflows/release.yml:2: ${pin('actions/checkout@v7')}`,
      `.github/workflows/release.yml:3: ${pin('actions/setup-node@820762786026740c76f36085b0efc47a31fe502')}`,
      `.github/workflows/release.yml:4: ${pin('actions/checkout@v7')}`,
      `.github/workflows/release.yml:6: ${pin('actions/cache@main')}`,
    ],
  );
});

test('accepts kebab-case web source and test paths, and route parameters and the root route', () => {
  assert.deepEqual(
    run({
      'apps/web/src/features/bank-accounts/hooks/use-bank-accounts.ts': '',
      'apps/web/src/components/core/date-picker.tsx': '',
      'apps/web/src/routes/accounts/$accountId.tsx': '',
      'apps/web/src/routes/__root.tsx': '',
      'apps/web/test/e2e/bank-accounts.spec.ts': '',
      'apps/web/scripts/checkEntrySize.mjs': '',
    }),
    [],
  );
});

test('reports a web source or test path that is not kebab-case', () => {
  const kebab = 'web file and folder names are kebab-case: a hook `useX` lives in `use-x.ts`';
  assert.deepEqual(
    run({
      'apps/web/src/features/bank-accounts/hooks/useBankAccounts.ts': '',
      'apps/web/src/components/DatePicker/index.tsx': '',
      'apps/web/test/e2e/bank_accounts.spec.ts': '',
      'apps/web/src/features/$accountId.tsx': '',
    }),
    [
      `apps/web/src/features/bank-accounts/hooks/useBankAccounts.ts:0: ${kebab}`,
      `apps/web/src/components/DatePicker/index.tsx:0: ${kebab}`,
      `apps/web/test/e2e/bank_accounts.spec.ts:0: ${kebab}`,
      `apps/web/src/features/$accountId.tsx:0: ${kebab}`,
    ],
  );
});

test('accepts the Tailwind Prettier plugin last in the web Prettier config', () => {
  assert.deepEqual(
    run({
      'apps/web/.prettierrc': JSON.stringify({
        plugins: ['@trivago/prettier-plugin-sort-imports', 'prettier-plugin-tailwindcss'],
      }),
    }),
    [],
  );
});

test('reports a web Prettier config whose last plugin is not the Tailwind plugin', () => {
  const last =
    'apps/web/.prettierrc:0: `prettier-plugin-tailwindcss` is the last Prettier plugin, as its README requires when other plugins are loaded';
  for (const plugins of [
    ['prettier-plugin-tailwindcss', '@trivago/prettier-plugin-sort-imports'],
    ['@trivago/prettier-plugin-sort-imports'],
  ]) {
    assert.deepEqual(run({'apps/web/.prettierrc': JSON.stringify({plugins})}), [last]);
  }
});
