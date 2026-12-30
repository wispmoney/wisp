import {
  QueryClient,
  QueryClientProvider,
  type UseQueryResult,
  onlineManager,
  useQuery,
} from '@tanstack/react-query';
import {act, createElement} from 'react';
import {afterEach, expect, test, vi} from 'vitest';

import {DEVICE_OFFLINE, type Failure, useHeldFailure} from '../../src/hooks/use-held-failure';
import {mountWithoutDom} from '../utils/mount-without-dom';

const SERVER = new Error('Server error');
const NEWER = new Error('Newer server error');
const KEY = ['read'];

type Query = UseQueryResult<string>;
type Answer = {resolve: (data: string) => void; reject: (error: Error) => void};

const ROUNDS = 10;
const settle = () =>
  act(async () => {
    for (let round = 0; round < ROUNDS; round++) await new Promise((done) => setTimeout(done));
  });

type Other = {queryFn: () => Promise<string>; isAfterRead?: boolean};
const LOADED_AT_ONCE: Other = {queryFn: () => Promise.resolve('Loaded')};

async function readInParent({
  other = LOADED_AT_ONCE,
  online = true,
  placeholder,
}: {other?: Other; online?: boolean; placeholder?: string} = {}) {
  const answers: Answer[] = [];
  const shown: (Failure | undefined)[] = [];
  const client = new QueryClient({defaultOptions: {queries: {retry: false}}});
  const latest = () => shown[shown.length - 1];
  let isBusy = false;
  function Child({read, rest, scope}: {read: Query; rest: Query; scope: string}) {
    const missing = read.data === undefined || rest.data === undefined;
    shown.push(useHeldFailure(read, {scope, section: {missing, reads: [rest]}}));
    return null;
  }
  function Parent({scope}: {scope: string}) {
    const read = useQuery({
      queryKey: KEY,
      queryFn: () => new Promise<string>((resolve, reject) => answers.push({resolve, reject})),
      placeholderData: placeholder,
    });
    const rest = useQuery({
      queryKey: ['other read'],
      queryFn: other.queryFn,
      enabled: !other.isAfterRead || read.data !== undefined,
    });
    return createElement(Child, {read, rest, scope});
  }
  const at = (scope: string) =>
    createElement(QueryClientProvider, {client}, createElement(Parent, {scope}));
  setOnline(online);
  const {rerender, unmount} = await mountWithoutDom(at('first'));
  mounted.push(unmount);
  await settle();
  return {
    client,
    says: () => latest()?.error,
    isBusy: () => isBusy,
    saidSince: (from: number) => shown.slice(from).map((failure) => failure?.error),
    renders: () => shown.length,
    press: async ({thenOnline = false} = {}) => {
      await act(() => {
        isBusy = true;
        void Promise.resolve(latest()!.retry()).then(() => (isBusy = false));
        if (thenOnline) setOnline(true);
        return Promise.resolve();
      });
      await settle();
    },
    answer: async (give: (answer: Answer) => void) => {
      give(answers[answers.length - 1]);
      await settle();
    },
    connect: async (isOnline: boolean) => {
      await act(() => Promise.resolve(setOnline(isOnline)));
      await settle();
    },
    showScope: (scope: string) => rerender(at(scope)),
  };
}

const mounted: (() => Promise<void>)[] = [];
function setOnline(online: boolean) {
  vi.stubGlobal('navigator', {onLine: online});
  onlineManager.setOnline(online);
}
afterEach(async () => {
  for (const unmount of mounted.splice(0)) await unmount();
  onlineManager.setOnline(true);
  vi.unstubAllGlobals();
});

type Read = Awaited<ReturnType<typeof readInParent>>;

async function expectPressOver({client, connect, says}: Read) {
  await connect(false);
  await act(() => {
    void client.refetchQueries({queryKey: KEY});
    return Promise.resolve();
  });
  await settle();
  expect(says()).toBe(DEVICE_OFFLINE);
  await connect(true);
  expect(says(), 'loading rows').toBe(undefined);
}

test('a read tried again offline says so until it has loaded, back online too', async () => {
  const read = await readInParent();
  await read.answer(({reject}) => reject(SERVER));
  expect(read.says()).toBe(SERVER);
  await read.connect(false);
  await read.press();
  expect(read.says()).toBe(DEVICE_OFFLINE);
  const waiting = read.renders();
  await read.connect(true);
  expect(read.says()).toBe(DEVICE_OFFLINE);
  await read.answer(({resolve}) => resolve('Loaded'));
  expect(read.says()).toBe(undefined);
  expect(new Set(read.saidSince(waiting))).toEqual(new Set([DEVICE_OFFLINE, undefined]));
});

test('a read tried again offline says so until it has loaded, also when the connection returns at once', async () => {
  const read = await readInParent();
  await read.answer(({reject}) => reject(SERVER));
  await read.connect(false);
  const before = read.renders();
  await read.press({thenOnline: true});
  expect(read.says()).toBe(DEVICE_OFFLINE);
  await read.answer(({resolve}) => resolve('Loaded'));
  expect(read.says()).toBe(undefined);
  expect(new Set(read.saidSince(before))).toEqual(new Set([DEVICE_OFFLINE, undefined]));
});

test('a press on a read that already waits keeps its message once it loads', async () => {
  const read = await readInParent();
  await read.answer(({reject}) => reject(SERVER));
  await read.connect(false);
  await act(() => {
    void read.client.refetchQueries({queryKey: KEY});
    return Promise.resolve();
  });
  await settle();
  await read.press();
  await read.connect(true);
  expect(read.says()).toBe(DEVICE_OFFLINE);
});

test('a second press lasts as long as the read it joined', async () => {
  const read = await readInParent();
  await read.answer(({reject}) => reject(SERVER));
  await read.connect(false);
  await read.press();
  await read.press();
  await read.connect(true);
  expect(read.says()).toBe(DEVICE_OFFLINE);
  await read.answer(({reject}) => reject(NEWER));
  expect(read.says()).toBe(NEWER);
  await expectPressOver(read);
});

test('a press ends when its read fails at once', async () => {
  const read = await readInParent();
  await read.answer(({reject}) => reject(SERVER));
  await read.press();
  await read.answer(({reject}) => reject(NEWER));
  expect(read.says()).toBe(NEWER);
  await expectPressOver(read);
});

test('a read tried again over an earlier list keeps its message until there is an answer', async () => {
  const read = await readInParent({placeholder: 'Earlier list'});
  await read.answer(({reject}) => reject(SERVER));
  expect(read.says()).toBe(SERVER);
  const failed = read.renders();
  await read.press();
  expect(read.isBusy()).toBe(true);
  expect(new Set(read.saidSince(failed))).toEqual(new Set([SERVER]));
  await read.answer(({reject}) => reject(NEWER));
  expect(read.says()).toBe(NEWER);
  await read.press();
  await read.answer(({resolve}) => resolve('Loaded'));
  expect(read.says()).toBe(undefined);
});

test('a press ends when its read is cancelled', async () => {
  const read = await readInParent();
  await read.answer(({reject}) => reject(SERVER));
  await read.press();
  await act(async () => read.client.cancelQueries({queryKey: KEY}));
  await settle();
  expect(read.says()).toBe(SERVER);
  await expectPressOver(read);
});

test('a press stays with the filters it was made for', async () => {
  const read = await readInParent();
  await read.answer(({reject}) => reject(SERVER));
  await read.press();
  expect(read.says()).toBe(SERVER);
  await read.showScope('second');
  expect(read.says()).toBe(undefined);
});

for (const {when, isAfterRead} of [
  {when: 'is still being read', isAfterRead: false},
  {when: 'is read only then', isAfterRead: true},
])
  test(`a section tried again stays busy while something else it needs ${when}`, async () => {
    let load: (data: string) => void = () => undefined;
    const queryFn = () => new Promise<string>((resolve) => (load = resolve));
    const read = await readInParent({other: {queryFn, isAfterRead}, online: false});
    expect(read.says()).toBe(DEVICE_OFFLINE);
    await read.press();
    await read.connect(true);
    await read.answer(({resolve}) => resolve('Loaded'));
    expect(read.says()).toBe(DEVICE_OFFLINE);
    expect(read.isBusy()).toBe(true);
    await act(() => Promise.resolve(load('Loaded')));
    await settle();
    expect(read.says()).toBe(undefined);
    expect(read.isBusy()).toBe(false);
  });
