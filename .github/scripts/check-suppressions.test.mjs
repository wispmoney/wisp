import assert from 'node:assert/strict';
import {execFileSync, spawnSync} from 'node:child_process';
import {mkdirSync, mkdtempSync, renameSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import path from 'node:path';
import {afterEach, beforeEach, test} from 'node:test';
import {fileURLToPath} from 'node:url';

const SCRIPT = fileURLToPath(new URL('./check-suppressions.mjs', import.meta.url));
const OLD = 'src/features/old/panel.tsx';
const SOURCE = Array.from({length: 20}, (_, line) => `export const row${line} = ${line};\n`).join('');

let repo;

const git = (...args) =>
  execFileSync(
    'git',
    ['-c', 'user.name=Test', '-c', 'user.email=user@example.com', '-c', 'commit.gpgsign=false', ...args],
    {cwd: repo, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']},
  ).trim();

function write(file, content) {
  const target = path.join(repo, 'apps/web', file);
  mkdirSync(path.dirname(target), {recursive: true});
  writeFileSync(target, content);
}

const list = (entries) => write('eslint-suppressions.json', JSON.stringify(entries));

function commit(message) {
  git('add', '-A');
  git('commit', '-q', '-m', message);
}

function run(args, env = process.env) {
  const {status, stdout, stderr} = spawnSync(process.execPath, [SCRIPT, ...args], {cwd: repo, encoding: 'utf8', env});
  return {ok: status === 0, output: stdout + stderr};
}

const check = (...args) => run(args);

// Git: sets GIT_DIR for a hook run in a linked worktree, and then takes the current folder as the top of the checkout.
const checkInHook = () => run([], {...process.env, GIT_DIR: path.join(repo, '.git')});

beforeEach(() => {
  repo = mkdtempSync(path.join(tmpdir(), 'check-suppressions-'));
  git('init', '-q', '-b', 'main');
  write(OLD, SOURCE);
  write('src/other.ts', 'export const other = 1;\n');
  commit('base');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('checkout', '-q', '-b', 'redesign');
  list({[OLD]: {'design/values': {count: 3}, 'layers/imports': {count: 1}}});
  commit('list');
  git('update-ref', 'refs/remotes/origin/redesign', 'HEAD');
  git('checkout', '-q', '-b', 'change');
});

afterEach(() => rmSync(repo, {recursive: true, force: true}));

test('an added entry is refused', () => {
  list({
    [OLD]: {'design/values': {count: 3}, 'layers/imports': {count: 1}, 'queries/shared-options': {count: 1}},
    'src/other.ts': {'design/values': {count: 2}},
  });
  commit('add');
  const {ok, output} = check();
  assert.equal(ok, false);
  assert.match(output, /src\/features\/old\/panel\.tsx: queries\/shared-options 0 -> 1/);
  assert.match(output, /src\/other\.ts: design\/values 0 -> 2/);
});

test('a raised count is refused, also when later commits follow it', () => {
  list({[OLD]: {'design/values': {count: 4}, 'layers/imports': {count: 1}}});
  commit('raise');
  write('src/later.ts', 'export const later = 1;\n');
  commit('later');
  const {ok, output} = check();
  assert.equal(ok, false);
  assert.match(output, /design\/values 3 -> 4/);
  assert.doesNotMatch(output, /layers\/imports/);
});

test('a moved file keeps its entry under its new path, and no more than it had', () => {
  const moved = 'src/features/new/panel.tsx';
  mkdirSync(path.join(repo, 'apps/web/src/features/new'), {recursive: true});
  renameSync(path.join(repo, 'apps/web', OLD), path.join(repo, 'apps/web', moved));
  write(moved, SOURCE.replace('row3 = 3', 'row3 = 4'));
  list({[moved]: {'design/values': {count: 3}, 'layers/imports': {count: 1}}});
  commit('move');
  assert.equal(check().ok, true);
  assert.equal(checkInHook().ok, true);

  list({[moved]: {'design/values': {count: 5}}});
  assert.match(check().output, /src\/features\/new\/panel\.tsx: design\/values 3 -> 5/);
});

test('a file split off a listed one takes over its violations, and the two list no more than it had', () => {
  const split = 'src/features/new/panel.tsx';
  write(split, SOURCE);
  write(OLD, "export {row0} from '../new/panel';\n");
  list({[split]: {'design/values': {count: 3}, 'layers/imports': {count: 1}}});
  commit('split');
  assert.equal(check().ok, true);

  list({[OLD]: {'design/values': {count: 1}}, [split]: {'design/values': {count: 2}}});
  assert.equal(check().ok, true);

  list({[OLD]: {'design/values': {count: 1}}, [split]: {'design/values': {count: 3}}});
  const {ok, output} = check();
  assert.equal(ok, false);
  assert.match(output, /src\/features\/new\/panel\.tsx: design\/values 2 -> 3/);
});

test('fixed violations leave the list', () => {
  list({[OLD]: {'design/values': {count: 1}}});
  commit('fix some');
  assert.equal(check().ok, true);
  list({});
  commit('fix all');
  assert.equal(check().ok, true);
});

test('an entry for a deleted file is refused', () => {
  rmSync(path.join(repo, 'apps/web', OLD));
  commit('delete');
  const {ok, output} = check();
  assert.equal(ok, false);
  assert.match(output, /files that are gone[^]*src\/features\/old\/panel\.tsx/);
});

test('a new list is accepted when the base has none, except for files that are gone', () => {
  git('update-ref', 'refs/remotes/origin/redesign', 'main');
  const {ok, output} = check();
  assert.equal(ok, true);
  assert.match(output, /no list to compare with/);
  list({'src/gone.ts': {'design/values': {count: 1}}});
  assert.equal(check().ok, false);
});

test('a branch without the list passes', () => {
  git('checkout', '-q', 'main');
  assert.equal(check().ok, true);
});

test('merging main into redesign adds no entry for what main brings', () => {
  git('checkout', '-q', 'main');
  write('src/from-main.ts', 'export const added = 1;\n');
  commit('main moves on');
  git('update-ref', 'refs/remotes/origin/main', 'HEAD');
  git('merge', '-q', '--no-ff', '-m', 'merge', 'origin/redesign');
  assert.equal(check().ok, true);
  list({
    [OLD]: {'design/values': {count: 3}, 'layers/imports': {count: 1}},
    'src/from-main.ts': {'design/values': {count: 1}},
  });
  commit('list what main brings');
  assert.match(check().output, /src\/from-main\.ts: design\/values 0 -> 1/);
});

test("CI compares a pull request's merge commit with its first parent", () => {
  list({[OLD]: {'design/values': {count: 4}, 'layers/imports': {count: 1}}});
  commit('raise');
  git('checkout', '-q', 'redesign');
  git('merge', '-q', '--no-ff', '-m', 'merge', 'change');
  assert.match(check('HEAD^1').output, /design\/values 3 -> 4/);
});

test('an unknown base fails', () => {
  assert.equal(check('0123456789012345678901234567890123456789').ok, false);
  git('update-ref', '-d', 'refs/remotes/origin/redesign');
  const {ok, output} = check();
  assert.equal(ok, false);
  assert.match(output, /fetch it/);
});
