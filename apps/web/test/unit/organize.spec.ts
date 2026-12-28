import {beforeEach, expect, test, vi} from 'vitest';

const ROME = '00000000-0000-4000-8000-000000000001';
const ITALY = '00000000-0000-4000-8000-000000000002';
const TRIPS = '00000000-0000-4000-8000-000000000003';
const tags = (...ids: string[]) => ids.map((id) => ({id}));

type GoneTags = typeof import('@/features/banking/api/gone-tags');
let goneTags: GoneTags;

beforeEach(async () => {
  vi.resetModules();
  goneTags = await import('@/features/banking/api/gone-tags');
});

test('a filter on a merged tag becomes its target, once, also through a second merge', () => {
  const {currentTagIds, noteMerge, noteTags} = goneTags;
  noteTags(tags(ROME, ITALY, TRIPS));
  noteMerge(ROME, ITALY);
  expect(currentTagIds([ROME])).toEqual([ROME]);
  noteTags(tags(ITALY, TRIPS));
  expect(currentTagIds([ROME])).toEqual([ITALY]);
  expect(currentTagIds([ROME, ITALY])).toEqual([ITALY]);
  noteMerge(ITALY, TRIPS);
  noteTags(tags(TRIPS));
  expect(currentTagIds([ROME])).toEqual([TRIPS]);
});

test('a filter loses a deleted tag, keeps the others, and ends with its last one', () => {
  const {currentTagIds, noteTags} = goneTags;
  noteTags(tags(ROME, ITALY));
  noteTags(tags(ITALY));
  expect(currentTagIds([ROME, ITALY])).toEqual([ITALY]);
  expect(currentTagIds([ROME])).toBeUndefined();
});

test('a tag this browser never listed stays in the filter, and one that is listed again is back', () => {
  const {currentTagIds, noteTags} = goneTags;
  noteTags(tags(ITALY));
  expect(currentTagIds([ROME])).toEqual([ROME]);
  noteTags(tags(ROME, ITALY));
  noteTags(tags(ITALY));
  expect(currentTagIds([ROME])).toBeUndefined();
  noteTags(tags(ROME, ITALY));
  expect(currentTagIds([ROME])).toEqual([ROME]);
});
