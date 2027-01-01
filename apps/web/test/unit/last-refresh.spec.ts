import {InfiniteQueryObserver, QueryClient} from '@tanstack/react-query';
import {
  type PersistQueryClientOptions,
  persistQueryClient,
} from '@tanstack/react-query-persist-client';
import {afterEach, beforeEach, expect, test, vi} from 'vitest';

import {bankQueryKeys} from '../../src/features/banking/api/query-keys';
import type * as LastRefresh from '../../src/utils/last-refresh';
import {createHookHarness} from '../utils/hook-harness';

class HttpError extends Error {
  constructor(readonly status: number) {
    super();
  }
}
const ACCOUNT_KEY = ['example-account'];
const {load} = createHookHarness({
  '@/utils/api': {hasLeftPage: () => false, onAccountChangeElsewhere: () => {}},
  '@/utils/request-errors': {HttpError},
  '@/components/core/notice': {notice: {close: () => {}, warning: () => {}}},
  '@/hooks/use-current-account': {CURRENT_ACCOUNT_KEY: ACCOUNT_KEY},
  '@/utils/known-sizes': {},
  '@/utils/return-page': {},
});
const {lastRefreshOf, storeAnswer, trackRefreshes} = load(
  'src/utils/last-refresh.ts',
) as typeof LastRefresh;
const {createOfflinePersistence} = load('src/utils/offline-storage.ts') as {
  createOfflinePersistence: (
    client: QueryClient,
    options: {signOut: () => void},
  ) => Omit<PersistQueryClientOptions, 'queryClient'>;
};
const savedBankData = load('src/features/banking/api/saved-bank-data.ts') as object;

const MORNING = Date.parse('2026-11-03T08:00:00Z');
const NOON = Date.parse('2026-11-03T12:00:00Z');
const ANSWER_MS = 2_000;
const SAVE_MS = 1_000;
const LIST = bankQueryKeys.transactionsRoot;

type Pages = {pages: string[]; pageParams: number[]};
type Answer = (page: number) => Promise<string>;

const answers: Answer = (page) =>
  new Promise((resolve) => setTimeout(() => resolve(`page ${page} at ${Date.now()}`), ANSWER_MS));
const refuses =
  (status: number): Answer =>
  () =>
    new Promise((_, reject) => setTimeout(() => reject(new HttpError(status)), ANSWER_MS));

let storage: Map<string, string>;
let stops: (() => void)[] = [];

beforeEach(() => {
  vi.useFakeTimers({now: MORNING});
  storage = new Map();
  vi.stubGlobal('window', globalThis);
  vi.stubGlobal('localStorage', {
    getItem: (key: string) => storage.get(key) ?? null,
    setItem: (key: string, value: string) => storage.set(key, value),
    removeItem: (key: string) => storage.delete(key),
  });
});

afterEach(() => {
  for (const stop of stops) stop();
  stops = [];
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

async function openApp() {
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  trackRefreshes(client.getQueryCache());
  const [stopSaving, restored] = persistQueryClient({
    queryClient: client,
    ...createOfflinePersistence(client, {signOut: () => {}, ...savedBankData}),
  });
  await vi.advanceTimersByTimeAsync(0);
  await restored;
  let answer = answers;
  const list = new InfiniteQueryObserver<string, Error, Pages, typeof LIST, number>(client, {
    queryKey: LIST,
    queryFn: ({pageParam}) => answer(pageParam),
    initialPageParam: 0,
    getNextPageParam: (_, pages) => pages.length,
    enabled: false,
  });
  stops.push(
    stopSaving,
    list.subscribe(() => {}),
  );
  const settle = () => vi.advanceTimersByTimeAsync(2 * ANSWER_MS);
  return {
    client,
    refresh: async (reply: Answer = answers) => {
      answer = reply;
      void list.refetch();
      await settle();
    },
    loadMore: async (reply: Answer = answers) => {
      answer = reply;
      void list.fetchNextPage();
      await settle();
    },
    changeRow: (to: string) =>
      client.setQueryData<Pages>(LIST, (pages) => pages && {...pages, pages: [to]}),
    known: () => lastRefreshOf(client.getQueryCache().find({queryKey: LIST})!),
    close: () => {
      for (const stop of stops) stop();
      stops = [];
    },
  };
}
type App = Awaited<ReturnType<typeof openApp>>;

const savedReadAt = () => {
  const saved = JSON.parse([...storage.values()][0]) as {
    clientState: {queries: {queryKey: unknown[]; state: {dataUpdatedAt: number}}[]};
  };
  return saved.clientState.queries.find(({queryKey}) => queryKey[0] === LIST[0])?.state
    .dataUpdatedAt;
};

async function readInTheMorning() {
  const app = await openApp();
  app.client.setQueryData(ACCOUNT_KEY, {id: 'example-id'});
  await app.refresh();
  await vi.advanceTimersByTimeAsync(SAVE_MS);
  return app;
}

async function reopenedAtNoon() {
  const app = await readInTheMorning();
  app.close();
  vi.setSystemTime(NOON);
  return openApp();
}

async function openSinceTheMorning() {
  const app = await readInTheMorning();
  vi.setSystemTime(NOON);
  return app;
}

const OLD = MORNING + ANSWER_MS;
const NEW = NOON + ANSWER_MS;

const WAYS: {
  way: string;
  run: (app: App) => unknown;
  readAt: number;
  hasFailed?: boolean;
}[] = [
  {way: 'nothing more', run: () => {}, readAt: OLD},
  {way: 'a whole refresh', run: ({refresh}) => refresh(), readAt: NEW},
  {
    way: 'a failed refresh',
    run: ({refresh}) => refresh(refuses(500)),
    readAt: OLD,
    hasFailed: true,
  },
  {way: 'a refresh that finds it gone', run: ({refresh}) => refresh(refuses(404)), readAt: OLD},
  {
    way: 'a cancelled refresh',
    run: async ({client, refresh}) => {
      const refreshed = refresh();
      await client.cancelQueries({queryKey: LIST});
      await refreshed;
    },
    readAt: OLD,
  },
  {way: 'a next page', run: ({loadMore}) => loadMore(), readAt: OLD},
  {way: 'a next page that fails', run: ({loadMore}) => loadMore(refuses(500)), readAt: OLD},
  {way: 'a changed row', run: ({changeRow}) => changeRow('changed'), readAt: OLD},
  {
    way: 'a failed refresh, then a next page and a changed row',
    run: async ({refresh, loadMore, changeRow}) => {
      await refresh(refuses(500));
      await loadMore();
      changeRow('changed');
    },
    readAt: OLD,
    hasFailed: true,
  },
  {
    way: 'a next page, then a cancelled refresh',
    run: async ({client, refresh, loadMore}) => {
      await loadMore();
      const refreshed = refresh();
      await client.cancelQueries({queryKey: LIST});
      await refreshed;
    },
    readAt: OLD,
  },
  {
    way: 'an optimistic change taken back',
    run: ({client, changeRow}) => {
      const before = client.getQueryData<Pages>(LIST);
      changeRow('changed');
      client.setQueryData(LIST, before);
    },
    readAt: OLD,
  },
  {
    way: 'a failed refresh, then the whole answer to a save',
    run: async ({client, refresh}) => {
      await refresh(refuses(500));
      vi.setSystemTime(NEW);
      storeAnswer(client, LIST, {pages: ['saved'], pageParams: [0]});
    },
    readAt: NEW,
  },
];

for (const {from, open} of [
  {from: 'read in this session', open: openSinceTheMorning},
  {from: 'restored from storage', open: reopenedAtNoon},
])
  test.each(WAYS)(
    `a list ${from}, then $way: the noted and the saved time are its last whole read`,
    async ({run, readAt, hasFailed = false}) => {
      const app = await open();
      await run(app);
      expect(app.known()).toMatchObject({readAt, hasFailed});
      await vi.advanceTimersByTimeAsync(2 * SAVE_MS);
      expect(savedReadAt()).toBe(readAt);
    },
  );

test('a list that was removed and read again counts from the new read', async () => {
  const app = await openSinceTheMorning();
  app.client.removeQueries({queryKey: LIST});
  app.client.setQueryData(LIST, {pages: ['read again'], pageParams: [0]});
  expect(app.known()).toMatchObject({readAt: NOON, hasFailed: false});
});

test('a list cleared for a new read has no time until its answer', async () => {
  const app = await openSinceTheMorning();
  app.client.getQueryCache().find({queryKey: LIST})!.reset();
  expect(app.known()).toMatchObject({readAt: 0, hasFailed: false});
});

test('a restored list is dropped 24 hours after its last whole read, whatever changed in it since', async () => {
  const app = await reopenedAtNoon();
  app.changeRow('changed');
  await vi.advanceTimersByTimeAsync(2 * SAVE_MS);
  app.close();
  vi.setSystemTime(OLD + 24 * 3_600_000);
  const {client} = await openApp();
  expect(client.getQueryData(LIST)).toBeUndefined();
});
