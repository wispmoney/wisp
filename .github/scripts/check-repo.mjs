#!/usr/bin/env node
// Repository rules no app's lint can see. Plain Node, no dependencies.
//
// - Spec rule: every tracked `apps/api/**/*spec*.ts` matches a pattern of one of the API's Jest configs (unit, E2E or
//   corpus), so no spec silently never runs.
// - Contracts rule: `packages/contracts/package.json` has no `dependencies`; both apps compile its source as is.
// - Pinning rule: every workflow `uses:` names an action at a full 40-character commit SHA (or a local `./` action).
//
// Usage: node .github/scripts/check-repo.mjs
// Run from anywhere inside the git checkout; only tracked files count.

import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {globToRegExp} from './check-docs.mjs';

const posix = path.posix;

// The API's Jest configs: the file, and where in it the config sits.
const API_JEST_CONFIGS = [
  {file: 'apps/api/package.json', key: 'jest'},
  {file: 'apps/api/test/jest-e2e.json'},
  {file: 'apps/api/test/jest-corpus.json'},
];
const API_SPEC = /^apps\/api\/.*spec[^/]*\.ts$/;
const CONTRACTS_PACKAGE = 'packages/contracts/package.json';
const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const USES = /^\s*(?:-\s+)?uses:\s*['"]?([^'"\s#]+)/;
const PINNED = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/;

/** A Jest config's test patterns as tests of a repository-relative path. */
function jestMatchers({file, key}, read) {
  const parsed = JSON.parse(read(file));
  const config = key ? parsed[key] : parsed;
  const rootDir = posix.normalize(posix.join(posix.dirname(file), config.rootDir ?? '.'));
  const matchers = (config.testMatch ?? []).map((glob) => {
    const pattern = globToRegExp(glob.replace('<rootDir>', rootDir));
    return (spec) => pattern.test(spec);
  });
  for (const source of [config.testRegex ?? []].flat()) {
    const pattern = new RegExp(source);
    matchers.push((spec) => pattern.test(spec));
  }
  return matchers;
}

export function checkRepo({tracked, read}) {
  const problems = [];

  const matchers = API_JEST_CONFIGS.flatMap((config) => jestMatchers(config, read));
  for (const spec of tracked.filter((file) => API_SPEC.test(file))) {
    if (!matchers.some((matches) => matches(spec))) {
      problems.push({
        file: spec,
        line: 0,
        message: 'no API Jest config (unit, E2E or corpus) runs this spec: rename it or extend a config',
      });
    }
  }

  const contracts = JSON.parse(read(CONTRACTS_PACKAGE));
  if (Object.keys(contracts.dependencies ?? {}).length > 0) {
    problems.push({
      file: CONTRACTS_PACKAGE,
      line: 0,
      message: 'the contracts package has no dependencies: both apps compile its source without installing it',
    });
  }

  for (const workflow of tracked.filter((file) => WORKFLOW.test(file))) {
    read(workflow)
      .split('\n')
      .forEach((text, index) => {
        const action = text.match(USES)?.[1];
        if (action && !action.startsWith('./') && !PINNED.test(action)) {
          problems.push({
            file: workflow,
            line: index + 1,
            message: `pin \`${action}\` to a full commit SHA, with its version in a comment`,
          });
        }
      });
  }

  return problems;
}

function main() {
  const root = execFileSync('git', ['rev-parse', '--show-toplevel'], {encoding: 'utf8'}).trim();
  const tracked = execFileSync('git', ['ls-files', '-z'], {cwd: root, encoding: 'utf8'})
    .split('\0')
    .filter(Boolean);
  const problems = checkRepo({tracked, read: (file) => readFileSync(path.join(root, file), 'utf8')});
  const annotate = process.env.GITHUB_ACTIONS === 'true';
  for (const {file, line, message} of problems) {
    console.error(
      annotate ? `::error file=${file},line=${line}::${message}` : `${file}:${line}: ${message}`,
    );
  }
  if (problems.length > 0) {
    console.error(`check-repo: ${problems.length} problem(s)`);
    process.exitCode = 1;
  } else {
    console.log('check-repo: specs run, contracts has no dependencies, actions are pinned');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
