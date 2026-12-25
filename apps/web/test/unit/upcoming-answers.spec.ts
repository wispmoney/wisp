import {beforeEach, expect, test, vi} from 'vitest';

import {createHookHarness} from '../utils/hook-harness';

const TODAY = '2026-10-15';
const get = vi.fn<(path: string) => Promise<unknown>>();
const HttpError = class extends Error {};
const {client, load, renderHook} = createHookHarness({'@/utils/api': {api: {get}, HttpError}});

beforeEach(() => client.clear());

test('an overtaken read of Upcoming leaves the newer lists in place', async () => {
  const {recurringQueryKeys} = load('src/features/banking/api/recurring-query-keys.ts') as {
    recurringQueryKeys: {lists: (asOf: string) => readonly string[]};
  };
  const stored = () => client.getQueryData(recurringQueryKeys.lists(TODAY));
  let answerOld!: (lists: string) => void;
  const answers = ['first lists', new Promise((resolve) => (answerOld = resolve)), 'newest lists'];
  get.mockImplementation(async (path) =>
    path.startsWith('/recurring-series/expected') ? 'expected' : answers.shift(),
  );
  renderHook('src/features/upcoming/api/upcoming-answers.ts', 'useUpcomingAnswers', TODAY, {
    enabled: true,
    listsOnly: false,
  });
  const [query] = client.getQueryCache().findAll({
    predicate: ({queryHash}) => queryHash.includes('expected'),
  });

  await query.fetch();
  expect(stored()).toBe('first lists');
  const overtaken = query.fetch().catch(() => undefined);
  try {
    await query.fetch(undefined, {cancelRefetch: true});
    expect(stored()).toBe('newest lists');
  } finally {
    answerOld('old lists');
  }
  await overtaken;
  await vi.waitFor(() => expect(get).toHaveBeenCalledTimes(6));
  await new Promise((resolve) => setTimeout(resolve));
  expect(stored()).toBe('newest lists');
});
