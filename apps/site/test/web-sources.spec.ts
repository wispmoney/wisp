import {expect, test} from '@playwright/test';
import {readFileSync, readdirSync, statSync} from 'node:fs';
import path from 'node:path';

const SITE = path.resolve(import.meta.dirname, '../src');
const WEB = path.resolve(import.meta.dirname, '../../web/src');
const CODE = /\.(tsx?|astro)$/;
const IMPORT =
  /^(?:import|export)\b(?! type\b)[^;'"]*?'([^']+)'|\bimport\('([^']+)'\)|^\s+import '([^']+)'/gm;

const isFile = (file: string) => statSync(file, {throwIfNoEntry: false})?.isFile();

function resolved(from: string, address: string) {
  const base = address.startsWith('@/')
    ? path.join(WEB, address.slice(2))
    : path.resolve(path.dirname(from), address);
  return ['', '.ts', '.tsx'].map((ending) => base + ending).find(isFile);
}

function reach(file: string, reached: Set<string>) {
  if (reached.has(file) || !CODE.test(file)) return;
  reached.add(file);
  for (const [, ...addresses] of readFileSync(file, 'utf8').matchAll(IMPORT)) {
    const address = addresses.find(Boolean)!;
    const target = /^(@\/|\.)/.test(address) && resolved(file, address);
    if (target) reach(target, reached);
  }
}

test('the stylesheet reads every web app component the site draws, or its classes would be missing', () => {
  const reached = new Set<string>();
  for (const file of readdirSync(SITE, {recursive: true, encoding: 'utf8'}))
    reach(path.join(SITE, file), reached);
  const drawn = [...reached]
    .map((file) => path.relative(WEB, file))
    .filter((file) => /^(components|hooks|features\/[^/]+\/components)\//.test(file));

  const css = readFileSync(`${SITE}/styles/site.css`, 'utf8');
  const listed = [...css.matchAll(/@source '(?:\.\.\/)+web\/src\/([^']+)'/g)].map(
    ([, file]) => file,
  );
  expect(listed).toEqual(drawn.toSorted());
});
