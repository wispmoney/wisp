import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {test} from 'node:test';

const zod = {zod: '^4.6.7'};
const synthetic = {
  'README.md': 'Synthetic app.\n',
  'docs.json': JSON.stringify({docs: ['README.md'], defaultBudget: 10, glossaryEntryWords: 10}),
  '.github/scripts/comment-names.json': '["Safari"]\n',
  'src/outside.ts': '// Safari: resets the scroll.\nexport const a = 1;\n',
  'apps/api/package.json': JSON.stringify({dependencies: zod, jest: {}}),
  'apps/api/test/jest-e2e.json': '{}',
  'apps/api/test/jest-mapper-rerun.json': '{}',
  'apps/web/package.json': JSON.stringify({dependencies: zod}),
  'apps/web/.prettierrc': JSON.stringify({plugins: ['prettier-plugin-tailwindcss']}),
  'packages/contracts/package.json': JSON.stringify({peerDependencies: zod}),
};

function run(t, checker, {files = {}, args = [], annotate = false} = {}) {
  const root = mkdtempSync(path.join(tmpdir(), 'checker-test-'));
  t.after(() => rmSync(root, {recursive: true}));
  for (const [file, content] of Object.entries({...synthetic, ...files})) {
    mkdirSync(path.dirname(path.join(root, file)), {recursive: true});
    writeFileSync(path.join(root, file), content);
  }
  execFileSync('git', ['init', '-q'], {cwd: root});
  execFileSync('git', ['add', '-A'], {cwd: root});
  writeFileSync(path.join(root, 'untracked.ts'), '// Not a checked form.\n');
  const {status, stdout, stderr} = spawnSync(
    process.execPath,
    [path.join(import.meta.dirname, checker), ...args],
    {cwd: root, encoding: 'utf8', env: {...process.env, GITHUB_ACTIONS: String(annotate)}},
  );
  return {status, stdout, stderr};
}

const KEBAB = 'web file and folder names are kebab-case: a hook `useX` lives in `use-x.ts`';

test('each checker accepts a tree without problems', (t) => {
  assert.deepEqual(run(t, 'check-repo.mjs'), {
    status: 0,
    stdout:
      "check-repo: specs run, contracts depends only on the apps' zod, web names are kebab-case, the Tailwind plugin is last, actions are pinned\n",
    stderr: '',
  });
  assert.deepEqual(run(t, 'check-docs.mjs', {args: ['--config', 'docs.json']}), {
    status: 0,
    stdout: 'check-docs: living docs match the repository and their budgets\n',
    stderr: '',
  });
  assert.deepEqual(run(t, 'check-comments.mjs'), {
    status: 0,
    stdout: 'check-comments: every comment is in a checked form\n',
    stderr: '',
  });
});

test('each checker lists its problems by file and line, and fails', (t) => {
  assert.deepEqual(run(t, 'check-repo.mjs', {files: {'apps/web/src/Bad.ts': ''}}), {
    status: 1,
    stdout: '',
    stderr: `apps/web/src/Bad.ts:0: ${KEBAB}\ncheck-repo: 1 problem(s)\n`,
  });
  assert.deepEqual(
    run(t, 'check-docs.mjs', {
      args: ['--config', 'docs.json'],
      files: {'README.md': 'One\ntwo `src/missing.ts`\n'},
    }),
    {
      status: 1,
      stdout: '',
      stderr: 'README.md:2: `src/missing.ts` does not exist\ncheck-docs: 1 problem(s)\n',
    },
  );
  const comments = run(t, 'check-comments.mjs', {
    args: ['src/bare.ts'],
    files: {'src/bare.ts': '// Adds one.\n', 'src/other.ts': '// Adds two.\n'},
  });
  assert.equal(comments.status, 1);
  assert.match(comments.stderr, /^src\/bare\.ts:1: .*\ncheck-comments: 1 problem\(s\)\n$/);
});

test('each checker escapes its GitHub annotations', (t) => {
  assert.equal(
    run(t, 'check-repo.mjs', {annotate: true, files: {'apps/web/src/Bad:50%,\n.ts': ''}}).stderr,
    `::error file=apps/web/src/Bad%3A50%25%2C%0A.ts,line=0::${KEBAB}\ncheck-repo: 1 problem(s)\n`,
  );
  assert.equal(
    run(t, 'check-docs.mjs', {
      annotate: true,
      args: ['--config', 'docs.json'],
      files: {'README.md': '`src/50%:,.ts`\n'},
    }).stderr,
    '::error file=README.md,line=1::`src/50%25:,.ts` does not exist\ncheck-docs: 1 problem(s)\n',
  );
  assert.match(
    run(t, 'check-comments.mjs', {
      annotate: true,
      args: ['src/a:b.ts'],
      files: {'src/a:b.ts': '// 100% sure.\n'},
    }).stderr,
    /^::error file=src\/a%3Ab\.ts,line=1::/,
  );
});
