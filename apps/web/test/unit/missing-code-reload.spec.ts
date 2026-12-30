import {afterEach, beforeEach, expect, test, vi} from 'vitest';

const ONE_FILE = new Error('Failed to fetch dynamically imported module: /assets/one.js');
const OTHER_FILE = new Error('Failed to fetch dynamically imported module: /assets/other.js');

let reloads = 0;
let marks: string[] = [];

async function freshPage({storageBlocked = false} = {}) {
  vi.stubGlobal('sessionStorage', {
    setItem: (key: string) => {
      if (storageBlocked) throw new Error('blocked');
      marks.push(key);
    },
  });
  vi.resetModules();
  return (await import('@/hooks/use-lazy-code')).reloadIfServerAnswers;
}

beforeEach(() => {
  reloads = 0;
  marks = [];
  vi.stubGlobal('window', {location: {pathname: '/', reload: () => reloads++}});
  vi.stubGlobal('fetch', () => Promise.resolve({ok: true}));
});

afterEach(() => vi.unstubAllGlobals());

test('two missing files share one check, which reloads once if either is still wanted and marks that one', async () => {
  const reloadIfServerAnswers = await freshPage();
  await Promise.all([
    reloadIfServerAnswers(ONE_FILE, () => false),
    reloadIfServerAnswers(OTHER_FILE, () => true),
  ]);
  expect(reloads).toBe(1);
  expect(marks).toEqual([expect.stringContaining('/assets/other.js')]);
});

test('a check nobody wants any more leaves the page, and a later one can reload it', async () => {
  const reloadIfServerAnswers = await freshPage();
  await reloadIfServerAnswers(ONE_FILE, () => false);
  expect(reloads).toBe(0);
  await reloadIfServerAnswers(ONE_FILE, () => true);
  expect(reloads).toBe(1);
});

test('with session storage blocked only a press reloads the page', async () => {
  const reloadIfServerAnswers = await freshPage({storageBlocked: true});
  await reloadIfServerAnswers(ONE_FILE, () => true);
  expect(reloads).toBe(0);
  await reloadIfServerAnswers(ONE_FILE, () => true, {isPress: true});
  expect(reloads).toBe(1);
});
