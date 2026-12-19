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
const WEB_PATH = /^apps\/web\/(?:src|test)\//;
const KEBAB_WORD = '[a-z0-9]+(?:-[a-z0-9]+)*';
const KEBAB = new RegExp(`^${KEBAB_WORD}$`);
const KEBAB_FILE = new RegExp(`^${KEBAB_WORD}(?:\\.${KEBAB_WORD})*$`);
// TanStack Router: names route parameters `$name` and the root route `__root`.
const ROUTE_FILE = /^(?:\$[a-zA-Z0-9]+|__root)\.tsx$/;
const WEB_PRETTIER = 'apps/web/.prettierrc';
const TAILWIND_PLUGIN = 'prettier-plugin-tailwindcss';
const WORKFLOW = /^\.github\/workflows\/[^/]+\.ya?ml$/;
const USES = /^\s*(-\s+)?["']?uses["']?\s*:\s*(\S+)/;
const PINNED = /^[\w.-]+\/[\w./-]+@[0-9a-f]{40}$/;

// Jest: ignore patterns are regexes over the absolute path.
function jestMatcher({file, key}, read) {
  const parsed = JSON.parse(read(file));
  const config = key ? parsed[key] : parsed;
  const rootDir = posix.normalize(posix.join(posix.dirname(file), config.rootDir ?? '.'));
  const patterns = [
    ...(config.testMatch ?? []).map((glob) => globToRegExp(glob.replace('<rootDir>', rootDir))),
    ...[config.testRegex ?? []].flat().map((source) => new RegExp(source)),
  ];
  const ignored = (config.testPathIgnorePatterns ?? []).map(
    (source) => new RegExp(source.replace('<rootDir>', `/${rootDir}`)),
  );
  return (spec) =>
    !ignored.some((pattern) => pattern.test(`/${spec}`)) && patterns.some((pattern) => pattern.test(spec));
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

  for (const file of tracked.filter((file) => WEB_PATH.test(file))) {
    const segments = file.replace(WEB_PATH, '').split('/');
    const name = segments.pop();
    const route = file.startsWith('apps/web/src/routes/') && ROUTE_FILE.test(name);
    if (!segments.every((segment) => KEBAB.test(segment)) || !(KEBAB_FILE.test(name) || route)) {
      problems.push({
        file,
        line: 0,
        message: 'web file and folder names are kebab-case: a hook `useX` lives in `use-x.ts`',
      });
    }
  }

  if (JSON.parse(read(WEB_PRETTIER)).plugins?.at(-1) !== TAILWIND_PLUGIN) {
    problems.push({
      file: WEB_PRETTIER,
      line: 0,
      message: `\`${TAILWIND_PLUGIN}\` is the last Prettier plugin, as its README requires when other plugins are loaded`,
    });
  }

  for (const workflow of tracked.filter((file) => WORKFLOW.test(file))) {
    read(workflow)
      .split('\n')
      .forEach((text, index) => {
        const action = text.match(USES)?.[2];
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
    console.log(
      'check-repo: specs run, contracts has no dependencies, web names are kebab-case, the Tailwind plugin is last, actions are pinned',
    );
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  main();
}
