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
    '',
  ].join('\n'),
};

function run(changes = {}) {
  const files = {...synthetic, ...changes};
  return checkRepo({tracked: Object.keys(files), read: (file) => files[file]}).map(
    ({file, line, message}) => `${file}:${line}: ${message}`,
  );
}

const NOT_RUN = 'no API Jest config (unit, E2E or corpus) runs this spec: rename it or extend a config';

test('accepts specs that a Jest config runs by test pattern or test regex', () => {
  assert.deepEqual(
    run({
      'apps/api/src/app/core/other.spec.ts': '',
      'apps/api/test/e2e/auth/other.e2e.spec.ts': '',
      'apps/api/test/corpus/other.spec.ts': '',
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

test('reads Jest test patterns with brace expansion and ordered exclusions', () => {
  assert.deepEqual(
    run({
      'apps/api/package.json': JSON.stringify({
        jest: {
          rootDir: '.',
          testMatch: [
            '<rootDir>/{src,eslint-rules}/**/*.spec.ts',
            '!<rootDir>/src/experimental/*.spec.ts',
            '<rootDir>/src/experimental/kept.spec.ts',
          ],
        },
      }),
      'apps/api/eslint-rules/example.spec.ts': '',
      'apps/api/src/experimental/example.spec.ts': '',
      'apps/api/src/experimental/kept.spec.ts': '',
    }),
    [`apps/api/src/experimental/example.spec.ts:0: ${NOT_RUN}`],
  );
});

test('reports a spec that a Jest config matches but its ignore patterns leave out', () => {
  assert.deepEqual(
    run({
      'apps/api/package.json': JSON.stringify({
        jest: {
          rootDir: '.',
          testMatch: ['<rootDir>/src/**/*.spec.ts'],
          testPathIgnorePatterns: ['<rootDir>/src/experimental/'],
          modulePathIgnorePatterns: ['<rootDir>/src/generated'],
        },
      }),
      'apps/api/test/jest-e2e.json': JSON.stringify({
        rootDir: '..',
        testRegex: '.e2e.spec.ts$',
        testPathIgnorePatterns: ['/fixtures/'],
      }),
      'apps/api/src/experimental/example.spec.ts': '',
      'apps/api/src/generated/example.spec.ts': '',
      'apps/api/test/e2e/fixtures/example.e2e.spec.ts': '',
      'apps/api/src/app/experimental/kept.spec.ts': '',
    }),
    [
      `apps/api/src/experimental/example.spec.ts:0: ${NOT_RUN}`,
      `apps/api/src/generated/example.spec.ts:0: ${NOT_RUN}`,
      `apps/api/test/e2e/fixtures/example.e2e.spec.ts:0: ${NOT_RUN}`,
    ],
  );
});

test('accepts a contracts package with only development dependencies', () => {
  assert.deepEqual(
    run({
      'packages/contracts/package.json': JSON.stringify({
        name: '@example/contracts',
        devDependencies: {typescript: '^6.0.0'},
      }),
    }),
    [],
  );
});

test('reports a runtime, optional, peer or bundled dependency of the contracts package', () => {
  const problem =
    'packages/contracts/package.json:0: the contracts package has no dependencies: both apps compile its source without installing it';
  for (const dependencies of [
    {dependencies: {zod: '^4.0.0'}},
    {optionalDependencies: {zod: '^4.0.0'}},
    {peerDependencies: {zod: '^4.0.0'}},
    {bundledDependencies: ['zod']},
    {bundleDependencies: ['zod']},
  ]) {
    assert.deepEqual(
      run({'packages/contracts/package.json': JSON.stringify({name: '@example/contracts', ...dependencies})}),
      [problem],
    );
  }
});

test('accepts actions pinned to a commit SHA and local actions', () => {
  assert.deepEqual(
    run({
      '.github/workflows/release.yml': [
        'steps:',
        '    - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7',
        '    - "uses": actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7',
        '    - {name: Checkout, uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1}',
        '    - name: Local',
        '      uses: ./.github/actions/example',
        '    - uses:',
        '          actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
        '    - name: Write an example workflow',
        '      run: |',
        "        cat > example.yml <<'YAML'",
        '        steps:',
        '          - uses: example/action@v1',
        '        YAML',
        '',
        '    - name: Folded',
        '      run: >-',
        '        uses: example/action@v1',
        '    - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1',
        '    - run: \'echo "Example, uses: example/action@v1"\'',
        '    - run: "echo \'it\'\'s {uses: example/action@v1}\'"',
        '    - {name: "a, b", run: \'echo ", uses: example/action@v1"\'}',
        "    - run: 'it''s, uses: example/action@v1'",
        '    - run: "echo \\", uses: example/action@v1"',
        "'key, uses: example/action@v1': value",
        "    - {args: [a, 'b, uses: example/action@v1']}",
        '    - run: echo ready # example {uses: example/action@v1}',
        '    # {uses: example/action@v1}',
        '    - uses: ./.github/actions/example # , uses: example/action@v1',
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
        "    - uses: 'docker/login-action@main'",
        '    - uses: actions/setup-node@820762786026740c76f36085b0efc47a31fe502 # 39 characters',
        '    - "uses": actions/checkout@v7',
        "    - 'uses': actions/checkout@v7",
        '    - {name: Checkout, uses: actions/checkout@v7}',
        '    - uses:',
        "          'actions/setup-node@v4'",
        '    - name: Next',
        '    - {uses: actions/cache@v4} # {uses: actions/cache@v9}',
        'steps:',
        '    - run: |',
        '        echo done',
        '    - uses: actions/cache@v5',
        '    - {name: "a, b", uses: actions/cache@v3}',
        '',
      ].join('\n'),
    }),
    [
      `.github/workflows/release.yml:2: ${pin('actions/checkout@v7')}`,
      `.github/workflows/release.yml:3: ${pin('docker/login-action@main')}`,
      `.github/workflows/release.yml:4: ${pin('actions/setup-node@820762786026740c76f36085b0efc47a31fe502')}`,
      `.github/workflows/release.yml:5: ${pin('actions/checkout@v7')}`,
      `.github/workflows/release.yml:6: ${pin('actions/checkout@v7')}`,
      `.github/workflows/release.yml:7: ${pin('actions/checkout@v7')}`,
      `.github/workflows/release.yml:9: ${pin('actions/setup-node@v4')}`,
      `.github/workflows/release.yml:11: ${pin('actions/cache@v4')}`,
      `.github/workflows/release.yml:15: ${pin('actions/cache@v5')}`,
      `.github/workflows/release.yml:16: ${pin('actions/cache@v3')}`,
    ],
  );
});

test('accepts eslint-disable directives that give a reason, and directive text inside strings', () => {
  assert.deepEqual(
    run({
      'apps/api/src/app/example.ts': [
        '/* eslint-disable no-console -- a CLI script prints its result */',
        '// eslint-disable-next-line no-console -- the CLI prints its result',
        "const fixture = {code: '// eslint-disable-next-line no-console\\nconsole.log(1);'};",
        "const other = {code: 'console.log(1); /* eslint-disable-line no-console -- */'};",
        'const quoted = `it\'s "a" ${"\'"} // eslint-disable-line`;',
        "const escaped = 'it\\'s // eslint-disable-line';",
        'const multiline = {',
        '  code: `',
        '// eslint-disable-next-line no-console',
        '/* eslint-disable */',
        'console.log(`${`nested`}`);',
        '`,',
        '};',
        '',
      ].join('\n'),
      'apps/web/src/example.tsx': '{/* eslint-disable-next-line design/tokens -- a brand colour */}\n',
    }),
    [],
  );
});

test('reports an eslint-disable directive without a reason in app source', () => {
  const reason = 'say why after ` -- `: `// eslint-disable-next-line <rule> -- <why>`';
  assert.deepEqual(
    run({
      'apps/api/src/app/example.ts': '/* eslint-disable */\nconsole.log(1);\n',
      'apps/api/test/example.ts': [
        'console.log(1); // eslint-disable-line',
        `const unused = "it's ready"; // eslint-disable-line`,
        "const other = 'say \"hi\"'; /* eslint-disable-line */",
        'const fixture = `',
        '// eslint-disable-next-line no-console -- data',
        '`;',
        '// eslint-disable-next-line no-console',
        '',
      ].join('\n'),
      'apps/web/src/example.tsx': [
        'export const a = (',
        '  <div>',
        '    {/* eslint-disable-next-line */}',
        '  </div>',
        ');',
        '/* eslint-disable',
        '   no-console */',
        '/* eslint-disable no-console -- */',
        '// eslint-disable-next-line no-console --   ',
        '',
      ].join('\n'),
      'apps/web/eslint.config.js': '// eslint-disable-next-line no-undef\n',
      'ops/example.js': '/* eslint-disable */\n',
    }),
    [
      `apps/api/src/app/example.ts:1: ${reason}`,
      `apps/api/test/example.ts:1: ${reason}`,
      `apps/api/test/example.ts:2: ${reason}`,
      `apps/api/test/example.ts:3: ${reason}`,
      `apps/api/test/example.ts:7: ${reason}`,
      `apps/web/src/example.tsx:3: ${reason}`,
      `apps/web/src/example.tsx:6: ${reason}`,
      `apps/web/src/example.tsx:8: ${reason}`,
      `apps/web/src/example.tsx:9: ${reason}`,
      `apps/web/eslint.config.js:1: ${reason}`,
    ],
  );
});
