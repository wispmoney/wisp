import {afterEach, beforeEach, expect, test, vi} from 'vitest';

const ROME = '00000000-0000-4000-8000-000000000001';
const ITALY = '00000000-0000-4000-8000-000000000002';
const TRIPS = '00000000-0000-4000-8000-000000000003';
const tags = (...ids: string[]) => ids.map((id) => ({id}));

type GoneTags = typeof import('@/features/banking/api/gone-tags');
let goneTags: GoneTags;

async function loadPage() {
  vi.resetModules();
  goneTags = await import('@/features/banking/api/gone-tags');
}

beforeEach(async () => {
  vi.useFakeTimers({toFake: ['Date']});
  const saved = new Map<string, string>();
  vi.stubGlobal('sessionStorage', {
    getItem: (key: string) => saved.get(key) ?? null,
    setItem: (key: string, value: string) => void saved.set(key, value),
  });
  await loadPage();
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

test('a filter on a merged tag becomes its target, once, also through a second merge and after a reload', async () => {
  goneTags.noteTags(tags(ROME, ITALY, TRIPS), Date.now());
  goneTags.noteMerge(ROME, ITALY);
  expect(goneTags.currentTagIds([ROME])).toEqual([ROME]);
  goneTags.noteTags(tags(ITALY, TRIPS), Date.now());
  expect(goneTags.currentTagIds([ROME])).toEqual([ITALY]);
  expect(goneTags.currentTagIds([ROME, ITALY])).toEqual([ITALY]);
  goneTags.noteMerge(ITALY, TRIPS);
  goneTags.noteTags(tags(TRIPS), Date.now());
  expect(goneTags.currentTagIds([ROME])).toEqual([TRIPS]);
  await loadPage();
  expect(goneTags.currentTagIds([ROME])).toEqual([ROME]);
  goneTags.noteTags(tags(TRIPS), Date.now());
  expect(goneTags.currentTagIds([ROME])).toEqual([TRIPS]);
});

test('a merge whose tag is still listed did not happen, so the tag deleted later leaves the filter', () => {
  const {currentTagIds, noteMerge, noteTags} = goneTags;
  noteMerge(ROME, ITALY);
  noteTags(tags(ROME, ITALY), Date.now());
  noteTags(tags(ITALY), Date.now());
  expect(currentTagIds([ROME])).toBeUndefined();
});

test('a list read before a merge says nothing about it', () => {
  const {currentTagIds, noteMerge, noteTags} = goneTags;
  const before = Date.now();
  noteTags(tags(ROME, ITALY), before);
  vi.setSystemTime(before + 1000);
  noteMerge(ROME, ITALY);
  noteTags(tags(ROME, ITALY), before);
  noteTags(tags(ITALY), before + 2000);
  expect(currentTagIds([ROME])).toEqual([ITALY]);
});

test('a list read before a tag was made leaves the filter on it', () => {
  const {currentTagIds, noteNewTag, noteTags} = goneTags;
  const before = Date.now();
  noteTags(tags(ITALY), before);
  vi.setSystemTime(before + 1000);
  noteNewTag({id: ROME});
  noteTags(tags(ITALY), before);
  expect(currentTagIds([ROME])).toEqual([ROME]);
});

test('a filter loses a tag that is not in the list, keeps the others, and ends with its last one', () => {
  const {currentTagIds, noteTags} = goneTags;
  noteTags(tags(ITALY), Date.now());
  expect(currentTagIds([ROME, ITALY])).toEqual([ITALY]);
  expect(currentTagIds([ROME])).toBeUndefined();
});

test('a filter stays until the tags are read, and on a tag that was just made', () => {
  const {currentTagIds, noteNewTag, noteTags} = goneTags;
  expect(currentTagIds([ROME])).toEqual([ROME]);
  noteTags(tags(ITALY), Date.now());
  noteNewTag({id: ROME});
  expect(currentTagIds([ROME])).toEqual([ROME]);
});
