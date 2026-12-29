import {createServer} from 'node:http';
import type {AddressInfo} from 'node:net';
import {afterEach, expect, test, vi} from 'vitest';

import {startEarlySessionCheck, takeEarlySessionCheck} from '@/utils/early-session-check';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

test('an answer that arrived in time is used by code that loads after the time limit', async () => {
  const server = createServer((_request, response) => response.end('{"id":"example"}')).listen(0);
  try {
    vi.stubGlobal('window', {});
    vi.stubGlobal('navigator', {onLine: true});
    vi.stubGlobal('localStorage', {getItem: () => null});
    const limit = new AbortController();
    vi.spyOn(AbortSignal, 'timeout').mockReturnValue(limit.signal);

    startEarlySessionCheck(`http://localhost:${(server.address() as AddressInfo).port}`);
    await window.wispEarlyCheck!.answer;
    limit.abort();

    await expect((await takeEarlySessionCheck())!.json()).resolves.toEqual({id: 'example'});
  } finally {
    server.close();
  }
});
