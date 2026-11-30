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

// A template literal runs across lines, with code in its `${}`; a quoted string ends at its line, so a quote in a
// regex literal can't swallow the rest of the file.
function commentStarts(text) {
  const starts = [];
  const templates = [];
  let depth = 0;
  let quote = null;
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (quote === '`') {
      if (char === '\\') index++;
      else if (char === '`') quote = null;
      else if (char === '$' && text[index + 1] === '{') {
        templates.push(depth);
        depth = 0;
        quote = null;
        index++;
      }
    } else if (quote !== null) {
      if (char === '\\') index++;
      else if (char === quote || char === '\n') quote = null;
    } else if (char === '/' && (text[index + 1] === '/' || text[index + 1] === '*')) {
      starts.push(index);
      const end = text[index + 1] === '/' ? text.indexOf('\n', index) : text.indexOf('*/', index + 2) + 1;
      index = end <= 0 ? text.length : end;
    } else if (`'"\``.includes(char)) quote = char;
    else if (char === '{') depth++;
    else if (char === '}') {
      if (depth > 0) depth--;
      else if (templates.length > 0) {
        depth = templates.pop();
        quote = '`';
      }
    }
  }
  return new Set(starts);
}

// A block scalar's text (`run: |`) is a string, not YAML keys; blanking it keeps every other line where it was.
function withoutBlockScalars(text) {
  let keyColumn = null;
  return text
    .split('\n')
    .map((line) => {
      if (keyColumn !== null && (line.trim() === '' || line.search(/\S/) > keyColumn)) return '';
      keyColumn = null;
      const block = line.match(/^(\s*(?:-\s+)?)[^\s#][^#]*:\s+[|>][-+\d]*\s*(?:#.*)?$/);
      if (block) keyColumn = block[1].length;
      return line;
    })
    .join('\n');
}

// A quote opens a YAML scalar only where a value starts, so the apostrophe in `it's` is plain text.
function insideQuotedScalar(text, index) {
  const lineStart = text.lastIndexOf('\n', index - 1) + 1;
  let previous = null;
  for (let at = lineStart; at < index; at++) {
    const char = text[at];
    if ((char === "'" || char === '"') && (previous === null || '-:[{,?'.includes(previous))) {
      let end = at + 1;
      while (end < text.length && text[end] !== '\n') {
        if (char === '"' && text[end] === '\\') end++;
        else if (text[end] === char && !(char === "'" && text[end + 1] === "'")) break;
        else if (char === "'" && text[end] === "'") end++;
        end++;
      }
      if (index < end) return true;
      at = end;
      previous = char;
    } else if (!/\s/.test(char)) previous = char;
  }
  return false;
}

// ESLint hides every report a disable comment covers, so a blanket `/* eslint-disable */` or a bare
// `// eslint-disable-line` also hides the lint report of its own missing reason.
function unreasonedDisables(text) {
  const lines = [];
  const comments = commentStarts(text);
  for (const match of text.matchAll(DISABLE_DIRECTIVE)) {
    if (!comments.has(match.index)) continue;
    const before = text.slice(text.lastIndexOf('\n', match.index) + 1, match.index);
    if (before !== '' && !/[\s{]$/.test(before)) continue;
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
    const text = withoutBlockScalars(read(workflow));
    for (const match of text.matchAll(USES)) {
      if (/^[{,]/.test(match[0]) && insideQuotedScalar(text, match.index)) continue;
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
