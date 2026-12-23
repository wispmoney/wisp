import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {copyFileSync, mkdirSync, mkdtempSync, rmSync, symlinkSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

import {checkComments, typeScriptPath} from './check-comments.mjs';

const synthetic = {
  '.github/scripts/comment-names.json': JSON.stringify(['Safari', 'Example Bank'], null, 2),
  'src/outside.ts':
    '// Safari: resets the scroll.\nexport const a = 1;\n// Example Bank: sends dates in UTC.\nexport const b = 1;\n',
};

function run(changes = {}, paths) {
  const files = {...synthetic, ...changes};
  return checkComments({tracked: Object.keys(files), read: (file) => files[file], paths}).map(
    ({file, line, message}) => `${file}:${line}: ${message}`,
  );
}

test('reports a bare sentence with the forms that would pass', () => {
  const problems = run({
    'src/example.ts': 'const a = 1;\n// Adds one to the total.\nexport const b = a + 1;\n',
  });
  assert.equal(problems.length, 1);
  assert.match(problems[0], /^src\/example\.ts:2: /);
  assert.match(problems[0], /comment-names\.json/);
  assert.match(problems[0], /"Heading": /);
});

test('accepts a comment that opens with a listed outside name', () => {
  assert.deepEqual(
    run({
      'src/example.ts': '// Safari: resets the scroll of a hidden element.\nexport const a = 1;\n',
    }),
    [],
  );
});

test('reports a `Name:` opening that is not on the list', () => {
  const problems = run({'src/example.ts': '// Chrome: keeps the scroll.\nexport const a = 1;\n'});
  assert.equal(problems.length, 1);
  assert.match(
    problems[0],
    /^src\/example\.ts:1: `Chrome` is not an outside name in \.github\/scripts\/comment-names\.json/,
  );
});

test('a block of line comments is one comment whose first line carries the form', () => {
  assert.deepEqual(
    run({
      'src/example.ts': [
        'export const a = 1;',
        '// Safari: resets the scroll of a hidden element,',
        '// so the list keeps its own offset.',
        'export const b = 2;',
        '',
        '// Keeps the offset.',
        '// Safari: resets it.',
        'export const c = 3;',
        '',
        '// eslint-disable-next-line no-console -- the CLI prints its report',
        '// Prints the report.',
        'console.log(c);',
        '',
        '// Safari: resets the scroll of a hidden element.',
        '',
        '// Prints the report.',
        'console.log(c);',
        '',
        'console.log(a); // Safari: logs it twice.',
        '// Logs it.',
        'console.log(b);',
      ].join('\n'),
      'ops/example.sh': ['echo a # Safari: ok', '# Echoes a.', 'echo b', ''].join('\n'),
    }).map((problem) => problem.split(': ')[0]),
    ['src/example.ts:6', 'src/example.ts:11', 'src/example.ts:16', 'src/example.ts:20', 'ops/example.sh:2'],
  );
});

test('a comment marker inside a string or JSX text is not a comment', () => {
  assert.deepEqual(
    run({
      'src/example.css': '@source \'./**/*.{ts,tsx}\';\n.a { content: "/* */"; }\n',
      'src/example.tsx': [
        "export const url = 'https://example.com/a';",
        'export const Link = () => <a href="https://example.com">see https://example.com // here</a>;',
        '',
      ].join('\n'),
    }),
    [],
  );
});

const DOC = '# Example\n\n## Lock order\n\nAccounts first.\n\n```md\n## Not a heading\n```\n';

test('accepts a link to a tracked doc heading followed by the rule', () => {
  assert.deepEqual(
    run({
      'docs/example.md': DOC,
      'src/example.ts':
        '// docs/example.md, "Lock order": the account row first.\nexport const a = 1;\n',
    }),
    [],
  );
});

test('reports a doc link to an untracked file, a relative path or a missing heading', () => {
  assert.deepEqual(
    run({
      'docs/example.md': DOC,
      'apps/demo/docs/guide.md': '# Guide\n',
      'apps/demo/src/example.ts': [
        '// docs/guide.md, "Guide": the rule.',
        'export const a = 1;',
        '// ../docs/guide.md, "Guide": the rule.',
        'export const b = 1;',
        '// docs/example.md, "Locks": the rule.',
        'export const c = 1;',
        '// docs/example.md, "Not a heading": the rule.',
        'export const d = 1;',
        '',
      ].join('\n'),
    }),
    [
      'apps/demo/src/example.ts:1: `docs/guide.md` is not a tracked file: link a doc by its path from the repo root',
      'apps/demo/src/example.ts:3: `../docs/guide.md` is relative: link a doc by its path from the repo root',
      'apps/demo/src/example.ts:5: `docs/example.md` has no heading "Locks"',
      'apps/demo/src/example.ts:7: `docs/example.md` has no heading "Not a heading"',
    ],
  );
});

test('accepts a spec link followed by the rule', () => {
  assert.deepEqual(
    run({
      'src/example.ts': [
        '// https://www.rfc-editor.org/rfc/rfc9116: the file expires within a year.',
        'export const d = 1;',
        '',
      ].join('\n'),
    }),
    [],
  );
});

test('reports a link to anything else: a blog, an issue id, an issue tracker URL', () => {
  assert.deepEqual(
    run({
      'src/example.ts': [
        '// https://example.com/blog: the retry waits.',
        'export const a = 1;',
        '// WISP-1',
        'export const b = 1;',
        '// https://linear.app/example/issue/WISP-1: the rule.',
        'export const c = 1;',
        '// WISP-1: the page overflows at 320px with large text.',
        'export const d = 1;',
        '// https://github.com/example/repo/issues/12: the retry waits for the lock.',
        'export const e = 1;',
        '',
      ].join('\n'),
    }).map((problem) => problem.split(': ')[0]),
    ['src/example.ts:1', 'src/example.ts:3', 'src/example.ts:5', 'src/example.ts:7', 'src/example.ts:9'],
  );
});

test('accepts JSDoc in the contracts package source and nowhere else', () => {
  const shape =
    '/**\n * The balance of one account, in minor units.\n */\nexport type Balance = number;\n';
  assert.deepEqual(
    run({'packages/contracts/src/balance.ts': shape, 'apps/demo/src/balance.ts': shape}).map(
      (problem) => problem.split(': ')[0],
    ),
    ['apps/demo/src/balance.ts:1'],
  );
});

test('accepts tool directives, and reports an eslint or ts directive without a reason', () => {
  assert.deepEqual(
    run({
      'src/example.ts': [
        '/// <reference types="vite/client" />',
        '/* eslint-disable no-console -- the CLI prints its report */',
        '// eslint-disable-next-line no-console -- the CLI prints its report',
        'console.log(1);',
        '// eslint-enable no-console -- end of the report',
        '// prettier-ignore',
        'const grid = [1,0,',
        '              0,1];',
        '// @ts-expect-error -- the fixture passes a wrong type on purpose',
        'export const a: number = grid;',
        '// eslint-disable-next-line no-console',
        'console.log(2);',
        '// @ts-expect-error',
        'export const b: number = grid;',
        '',
      ].join('\n'),
      'scripts/example.mjs':
        "/** @type {import('eslint').Rule.RuleModule} */\nexport const rule = {};\n",
    }),
    [
      'src/example.ts:11: give this directive a reason after ` -- `',
      'src/example.ts:13: give this directive a reason after ` -- `',
    ],
  );
});

const FAMILIES = {
  'ops/example.sh': (text) => `# ${text.join('\n# ')}`,
  'src/example.css': (text) => `/* ${text.join('\n   ')} */`,
  'db/example.sql': (text) => `-- ${text.join('\n-- ')}`,
  'web/index.html': (text) => `<!-- ${text.join('\n     ')} -->`,
  'templates/example.hbs': (text) => `{{!-- ${text.join('\n       ')} --}}`,
  'templates/short.hbs': (text) => `{{! ${text.join('\n    ')} }}`,
};

test('the same forms pass and fail in CSS, `#` languages, SQL, HTML and Handlebars', () => {
  for (const [file, comment] of Object.entries(FAMILIES)) {
    const lines = [
      comment([
        'Safari: resets the scroll of a hidden element,',
        'so the list keeps its own offset.',
      ]),
      'x',
      comment(['docs/example.md, "Lock order": the account row first.']),
      'x',
      comment(['WISP-1: the rule.']),
      'x',
      comment(['Adds one to the total,', 'then rounds.']),
      'x',
      '',
    ];
    assert.deepEqual(
      run({'docs/example.md': DOC, [file]: lines.join('\n')}).map(
        (problem) => problem.split(': ')[0],
      ),
      [`${file}:6`, `${file}:8`],
      file,
    );
  }
  assert.deepEqual(
    run({
      'web/closed.html': '<p>x</p>\n<!-- Adds one. --!>\n<p>y</p>\n',
      'web/closed.hbs': '<p>x</p>\n<!-- Adds one. --!>\n<p>y</p>\n',
    }).map((problem) => problem.split(': ')[0]),
    ['web/closed.html:2', 'web/closed.hbs:2'],
  );
});

test("accepts Outlook's conditional markup and still checks the comments beside it", () => {
  assert.deepEqual(
    run({
      'emails/layout.hbs':
        '<!--[if mso]>\n<style>p { color: red; }</style>\n<![endif]-->\n<!-- Adds one. -->\n',
    }).map((problem) => problem.split(': ')[0]),
    ['emails/layout.hbs:4'],
  );
});

test('accepts shebangs, shellcheck directives and the version after a pinned action', () => {
  assert.deepEqual(
    run({
      'ops/example.sh': [
        '#!/usr/bin/env bash',
        '# shellcheck disable=SC2086 # the list is space-separated',
        "cat >script.sh <<'EOF'",
        '#!/usr/bin/env bash',
        'EOF',
        'echo "a # not a comment" \'b # nor this\' ${#items[@]} $#',
        'echo ok # Prints the result.',
        '',
      ].join('\n'),
      '.github/workflows/ci.yml': [
        'steps:',
        '    - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1',
        '    - run: echo hi # v7',
        '',
      ].join('\n'),
    }).map((problem) => problem.split(': ')[0]),
    ['ops/example.sh:7', '.github/workflows/ci.yml:3'],
  );
});

test('given paths, checks only those files and the files under those folders', () => {
  const sentence = '// Adds one.\nexport const a = 1;\n';
  assert.deepEqual(
    run(
      {
        'src/one.ts': sentence,
        'src/two.ts': sentence,
        'lib/three.ts': sentence,
        'lib-old/four.ts': sentence,
      },
      ['src/two.ts', 'lib/', 'scr'],
    ).map((problem) => problem.split(': ')[0]),
    ['scr:0', 'src/two.ts:1', 'lib/three.ts:1'],
  );
});

test('a whole-tree run reports each listed name that opens no comment', () => {
  const unused = {
    'src/outside.ts': '// Safari: resets the scroll.\nexport const a = 1;\n',
  };
  assert.deepEqual(run(unused), [
    '.github/scripts/comment-names.json:3: `Example Bank` opens no comment: remove it from the list',
  ]);
  assert.deepEqual(run(unused, ['src/']), []);
});

const typescript = path.resolve(typeScriptPath(), '../..');

function runWithPackagesIn(t, app) {
  const root = mkdtempSync(path.join(tmpdir(), 'check-comments-'));
  t.after(() => rmSync(root, {recursive: true, force: true}));
  const scripts = path.join(root, '.github/scripts');
  mkdirSync(scripts, {recursive: true});
  for (const name of ['check-comments.mjs', 'check-docs.mjs', 'checker.mjs']) {
    copyFileSync(new URL(name, import.meta.url), path.join(scripts, name));
  }
  writeFileSync(path.join(scripts, 'comment-names.json'), '[]');
  writeFileSync(path.join(root, 'example.ts'), '// Adds one.\nexport const a = 1;\n');
  if (app) {
    mkdirSync(path.join(root, 'apps', app, 'node_modules'), {recursive: true});
    symlinkSync(typescript, path.join(root, 'apps', app, 'node_modules/typescript'));
  }
  execFileSync('git', ['init', '-q'], {cwd: root});
  execFileSync('git', ['add', 'example.ts'], {cwd: root});
  return spawnSync(process.execPath, ['.github/scripts/check-comments.mjs'], {
    cwd: root,
    encoding: 'utf8',
    env: {...process.env, GITHUB_ACTIONS: ''},
  });
}

test('parses with the TypeScript of whichever app is installed', (t) => {
  for (const app of ['web', 'api']) {
    assert.match(runWithPackagesIn(t, app).stderr, /^example\.ts:1: /, app);
  }
  const neither = runWithPackagesIn(t, null);
  assert.equal(neither.status, 1);
  assert.match(neither.stderr, /run npm ci in apps\/web or apps\/api/);
});
