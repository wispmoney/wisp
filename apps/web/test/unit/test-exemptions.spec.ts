import {execFileSync, spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {afterEach, expect, test} from 'vitest';

const SCRIPT = new URL('../../scripts/check-test-exemptions.mjs', import.meta.url).pathname;
const LIST = 'eslint-rules/test-exemptions.json';

type Exemptions = Record<string, string[]>;

const repos: string[] = [];
afterEach(() => {
  for (const repo of repos.splice(0)) rmSync(repo, {recursive: true, force: true});
});

function repoWith(base: Exemptions | null) {
  const repo = mkdtempSync(join(tmpdir(), 'test-exemptions-'));
  repos.push(repo);
  const git = (...args: string[]) => execFileSync('git', args, {cwd: repo, stdio: 'pipe'});
  git('init', '--quiet', '--initial-branch=main');
  mkdirSync(join(repo, 'eslint-rules'));
  writeFileSync(join(repo, 'README.md'), 'Example\n');
  if (base) writeFileSync(join(repo, LIST), JSON.stringify(base));
  git('add', '.');
  git(
    '-c',
    'user.name=Example',
    '-c',
    'user.email=user@example.com',
    'commit',
    '--quiet',
    '-m',
    'base',
  );
  return repo;
}

function check(repo: string, current: Exemptions, base = 'main') {
  writeFileSync(join(repo, LIST), JSON.stringify(current));
  const run = spawnSync(process.execPath, [SCRIPT, base], {cwd: repo, encoding: 'utf8'});
  return {code: run.status, output: run.stdout + run.stderr};
}

const BASE = {
  'test/e2e/a.spec.ts': ['max-lines', 'wisp-playwright/test-id'],
  'test/e2e/b.spec.ts': ['playwright/no-wait-for-timeout'],
};

test('passes when the list keeps or drops entries', () => {
  const repo = repoWith(BASE);

  expect(check(repo, BASE).code).toBe(0);
  expect(check(repo, {'test/e2e/a.spec.ts': ['wisp-playwright/test-id']}).code).toBe(0);
});

test('refuses a file added to the list, naming it and its rule', () => {
  const {code, output} = check(repoWith(BASE), {
    ...BASE,
    'test/e2e/c.spec.ts': ['wisp-playwright/toast-helper'],
  });

  expect(output).toContain('test/e2e/c.spec.ts: wisp-playwright/toast-helper');
  expect(code).toBe(1);
});

test('refuses a rule added to a file already on the list', () => {
  const {code, output} = check(repoWith(BASE), {
    ...BASE,
    'test/e2e/b.spec.ts': ['playwright/no-wait-for-timeout', 'max-lines'],
  });

  expect(output).toContain('test/e2e/b.spec.ts: max-lines');
  expect(output).not.toContain('no-wait-for-timeout');
  expect(code).toBe(1);
});

test('passes when the base has no list yet', () => {
  expect(check(repoWith(null), BASE).code).toBe(0);
});

test('fails when the base revision is missing', () => {
  const {code, output} = check(repoWith(BASE), BASE, 'HEAD^1');

  expect(output).toContain('HEAD^1');
  expect(code).toBe(2);
});
