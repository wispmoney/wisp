import {expect, test} from '@playwright/test';

import {preloadRouteChunks} from '../../src/utils/preload-route-chunks';

test('startup continues and stops watching for a leave when a preload fails', async () => {
  const pendingChunk = new Promise<void>(() => {});
  const failedChunk = Promise.reject(new Error('Example route could not preload'));
  let watching = true;
  const ready = preloadRouteChunks([pendingChunk, failedChunk], () => {
    watching = false;
  });

  await Promise.all([
    expect.poll(() => watching).toBe(false),
    expect(ready).resolves.toBeUndefined(),
  ]);
});
