#!/usr/bin/env node

import {execFileSync} from 'node:child_process';
import {readFileSync} from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';

import {globToRegExp} from './check-docs.mjs';

const posix = path.posix;

const API_JEST_CONFIGS = [
  {file: 'apps/api/package.json', key: 'jest'},
  {file: 'apps/api/test/jest-e2e.json'},
  {file: 'apps/api/test/jest-corpus.json'},
];
const API_SPEC = /^apps\/api\/.*[.-]spec\.ts$/;
const CONTRACTS_PACKAGE = 'packages/contracts/package.json';
const INSTALLED_DEPENDENCIES = [
  'dependencies',
  'optionalDependencies',
  'peerDependencies',
  'bundledDependencies',
  'bundleDependencies',
];
const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const USES = /(?:^\s*(?:-\s+)?|[{,]\s*)['"]?uses['"]?\s*:[^\S\n]*(?:#.*)?(?:\n\s*)?['"]?([^'"\s#,}]+)/gm;
const PINNED = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/;
const APP_SOURCE = /^apps\/(?:api|web)\/.*\.(?:[cm]?js|jsx|ts|tsx)$/;
const DISABLE_DIRECTIVE = /(\/\/|\/\*)\s*eslint-disable(?:-next-line|-line)?(?![\w-])/g;

function expandBraces(glob) {
  const group = glob.match(/\{([^{}]*)\}/);
  if (!group) return [glob];
  const [before, after] = [glob.slice(0, group.index), glob.slice(group.index + group[0].length)];
  return group[1].split(',').flatMap((option) => expandBraces(before + option + after));
}

// Jest reads `testMatch` in order: a path is kept by the last pattern that matches it or, for a `!` pattern, excludes
// it; a list of only `!` patterns keeps whatever none of them excludes.
function jestMatcher({file, key}, read) {
  const parsed = JSON.parse(read(file));
  const config = key ? parsed[key] : parsed;
  const rootDir = posix.normalize(posix.join(posix.dirname(file), config.rootDir ?? '.'));
  const globs = (config.testMatch ?? []).map((glob) => {
    const negated = glob.startsWith('!');
    const patterns = expandBraces(glob.slice(negated ? 1 : 0).replace('<rootDir>', rootDir)).map(globToRegExp);
    return {negated, matches: (spec) => patterns.some((pattern) => pattern.test(spec))};
  });
  const regexes = [config.testRegex ?? []].flat().map((source) => new RegExp(source));
  return (spec) => {
    let kept;
    for (const {negated, matches} of globs) if (matches(spec)) kept = !negated;
    const byGlob = globs.length > 0 && globs.every(({negated}) => negated) ? kept !== false : kept === true;
    return byGlob || regexes.some((pattern) => pattern.test(spec));
  };
}

function endsInsideString(line) {
  let quote = null;
  for (let index = 0; index < line.length; index++) {
    const char = line[index];
    if (quote === null) {
      if (`'"\``.includes(char)) quote = char;
    } else if (char === '\\') index++;
    else if (char === quote) quote = null;
  }
  return quote !== null;
}

// ESLint hides every report a disable comment covers, so a blanket `/* eslint-disable */` or a bare
// `// eslint-disable-line` also hides the lint report of its own missing reason. Directive text inside a string (a
// lint rule's test fixture) follows an unclosed quote on its line.
function unreasonedDisables(text) {
  const lines = [];
  for (const match of text.matchAll(DISABLE_DIRECTIVE)) {
    const before = text.slice(text.lastIndexOf('\n', match.index) + 1, match.index);
    if (before !== '' && !/[\s{]$/.test(before)) continue;
    if (endsInsideString(before)) continue;
    const bodyStart = match.index + match[0].length;
    const end = match[1] === '//' ? text.indexOf('\n', bodyStart) : text.indexOf('*/', bodyStart);
    const body = text.slice(bodyStart, end === -1 ? undefined : end);
    if (!body.split(/\s--\s/)[1]?.trim()) lines.push(text.slice(0, match.index).split('\n').length);
  }
  return lines;
}

export function checkRepo({tracked, read}) {
  const problems = [];

  const matchers = API_JEST_CONFIGS.map((config) => jestMatcher(config, read));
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
  if (INSTALLED_DEPENDENCIES.some((field) => Object.keys(contracts[field] ?? {}).length > 0)) {
    problems.push({
      file: CONTRACTS_PACKAGE,
      line: 0,
      message: 'the contracts package has no dependencies: both apps compile its source without installing it',
    });
  }

  for (const workflow of tracked.filter((file) => WORKFLOW.test(file))) {
    const text = read(workflow);
    for (const match of text.matchAll(USES)) {
      const action = match[1];
      if (action.startsWith('./') || PINNED.test(action)) continue;
      problems.push({
        file: workflow,
        line: text.slice(0, match.index + match[0].length).split('\n').length,
        message: `pin \`${action}\` to a full commit SHA, with its version in a comment`,
      });
    }
  }

  for (const source of tracked.filter((file) => APP_SOURCE.test(file))) {
    for (const line of unreasonedDisables(read(source))) {
      problems.push({
        file: source,
        line,
        message: 'say why after ` -- `: `// eslint-disable-next-line <rule> -- <why>`',
      });
    }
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
    console.log('check-repo: specs run, contracts has no dependencies, actions are pinned, disables give reasons');
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
