#!/usr/bin/env node

import path from 'node:path';

import {globToRegExp} from './check-docs.mjs';
import {runChecker} from './checker.mjs';

const posix = path.posix;

const API_JEST_CONFIGS = [
  {file: 'apps/api/package.json', key: 'jest'},
  {file: 'apps/api/test/jest-e2e.json'},
  {file: 'apps/api/test/jest-mapper-rerun.json'},
];
const API_SPEC = /^apps\/api\/.*[.-]spec\.ts$/;
const CONTRACTS_PACKAGE = 'packages/contracts/package.json';
const APP_PACKAGES = ['apps/api/package.json', 'apps/web/package.json'];
const INSTALLED_DEPENDENCIES = [
  'dependencies',
  'optionalDependencies',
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

const majorOf = (range) => range?.match(/^\D*(\d+)\./)?.[1];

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
  const report = (file, message, line = 0) => problems.push({file, line, message});

  const matchers = API_JEST_CONFIGS.map((config) => jestMatcher(config, read));
  for (const spec of tracked.filter((file) => API_SPEC.test(file))) {
    if (!matchers.some((matches) => matches(spec))) {
      report(
        spec,
        'no API Jest config (unit, E2E or mapper rerun) runs this spec: rename it or extend a config',
      );
    }
  }

  const contracts = JSON.parse(read(CONTRACTS_PACKAGE));
  const peers = Object.keys(contracts.peerDependencies ?? {});
  if (
    INSTALLED_DEPENDENCIES.some((field) => Object.keys(contracts[field] ?? {}).length > 0) ||
    peers.some((name) => name !== 'zod')
  ) {
    report(
      CONTRACTS_PACKAGE,
      'the contracts package depends only on zod, as a peer: each app supplies its own copy',
    );
  }
  const zodMajor = majorOf(contracts.peerDependencies?.zod);
  for (const file of APP_PACKAGES) {
    if (majorOf(JSON.parse(read(file)).dependencies?.zod) !== zodMajor) {
      report(
        file,
        `zod ${zodMajor} is the contracts package's peer, so the API and the web app use zod ${zodMajor} too`,
      );
    }
  }

  for (const file of tracked.filter((file) => WEB_PATH.test(file))) {
    const segments = file.replace(WEB_PATH, '').split('/');
    const name = segments.pop();
    const route = file.startsWith('apps/web/src/routes/') && ROUTE_FILE.test(name);
    if (!segments.every((segment) => KEBAB.test(segment)) || !(KEBAB_FILE.test(name) || route)) {
      report(file, 'web file and folder names are kebab-case: a hook `useX` lives in `use-x.ts`');
    }
  }

  if (JSON.parse(read(WEB_PRETTIER)).plugins?.at(-1) !== TAILWIND_PLUGIN) {
    report(
      WEB_PRETTIER,
      `\`${TAILWIND_PLUGIN}\` is the last Prettier plugin, as its README requires when other plugins are loaded`,
    );
  }

  for (const workflow of tracked.filter((file) => WORKFLOW.test(file))) {
    read(workflow)
      .split('\n')
      .forEach((text, index) => {
        const action = text.match(USES)?.[2];
        if (action && !action.startsWith('./') && !PINNED.test(action)) {
          report(
            workflow,
            `pin \`${action}\` to a full commit SHA, with its version in a comment`,
            index + 1,
          );
        }
      });
  }

  return problems;
}

if (import.meta.main) {
  runChecker({
    name: 'check-repo',
    passed:
      "specs run, contracts depends only on the apps' zod, web names are kebab-case, the Tailwind plugin is last, actions are pinned",
    check: checkRepo,
  });
}
