import {expect} from '@playwright/test';
import {readFileSync} from 'node:fs';

export function routerPaths() {
  const tree = readFileSync(`${import.meta.dirname}/../../src/routeTree.gen.ts`, 'utf8');
  const block = /export interface FileRoutesByFullPath \{([^}]*)\}/.exec(tree);
  expect(block, 'FileRoutesByFullPath in src/routeTree.gen.ts').not.toBeNull();
  return [...block![1].matchAll(/^\s*'([^']+)':/gm)].map(([, path]) => path);
}
