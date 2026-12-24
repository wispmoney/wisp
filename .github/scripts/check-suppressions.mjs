#!/usr/bin/env node

import {execFileSync} from 'node:child_process';
import {existsSync, readFileSync} from 'node:fs';
import path from 'node:path';

const WEB = 'apps/web';
const LIST = `${WEB}/eslint-suppressions.json`;
const INTEGRATION_BRANCH = 'origin/redesign';

const git = (...args) => execFileSync('git', args, {encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore']});

function succeeds(...args) {
  try {
    git(...args);
    return true;
  } catch {
    return false;
  }
}

function fail(message) {
  console.error(`check-suppressions: ${message}`);
  process.exit(1);
}

function baseCommit(given) {
  if (given) {
    if (!succeeds('rev-parse', '--verify', `${given}^{commit}`))
      fail(`${given} is missing; check out with fetch-depth 2`);
    return given;
  }
  if (!succeeds('merge-base', 'HEAD', INTEGRATION_BRANCH))
    fail(`no commit shared with ${INTEGRATION_BRANCH}; fetch it, or name the base commit`);
  return git('merge-base', 'HEAD', INTEGRATION_BRANCH).trim();
}

function sourceFiles(base) {
  // Git: `-C40%` also finds a file split off a short file that stays, and `-l0` lifts the limit above which it stops looking.
  const fields = git('diff', '-z', '-C40%', '-l0', `--relative=${WEB}`, '--diff-filter=CR', '--name-status', base, '--', WEB).split('\0');
  const sources = new Map();
  for (let i = 0; i + 2 < fields.length; i += 3) sources.set(fields[i + 2], fields[i + 1]);
  return sources;
}

process.chdir(git('rev-parse', '--show-toplevel').trim());
if (!existsSync(LIST)) {
  console.log(`check-suppressions: no ${LIST}`);
  process.exit(0);
}
const current = JSON.parse(readFileSync(LIST, 'utf8'));
const base = baseCommit(process.argv[2]);

const gone = Object.keys(current).filter((file) => !existsSync(path.join(WEB, file)));
const grown = [];
const comparable = succeeds('cat-file', '-e', `${base}:${LIST}`);
if (comparable) {
  const left = JSON.parse(git('show', `${base}:${LIST}`));
  const sources = sourceFiles(base);
  for (const [file, rules] of Object.entries(current)) {
    const allowed = left[sources.get(file) ?? file] ?? {};
    for (const [rule, {count}] of Object.entries(rules)) {
      const was = allowed[rule]?.count ?? 0;
      if (count > was) grown.push(`${file}: ${rule} ${was} -> ${count}`);
      else if (was) allowed[rule].count -= count;
    }
  }
}

const lines = (entries) => entries.map((entry) => `\n  ${entry}`).join('');
const problems = [];
if (grown.length)
  problems.push(
    `${LIST} only shrinks. Fix these violations as their lint messages say, instead of listing them:${lines(grown)}`,
  );
if (gone.length)
  problems.push(
    `${LIST} lists files that are gone. Remove a deleted file's entry, or rename a moved file's entry to its new path:${lines(gone)}`,
  );
if (problems.length) fail(problems.join('\n'));
const compared = git('rev-parse', '--short', base).trim();
console.log(
  comparable
    ? `check-suppressions: nothing added to the list since ${compared}`
    : `check-suppressions: ${compared} has no list to compare with`,
);
