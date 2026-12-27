import type {Page, Request} from '@playwright/test';

import {nextFrames} from './bank-refresh';

export async function requestsAnswered(page: Page) {
  const answered = new Set<Request>();
  for (;;) {
    const open = (await page.requests()).filter(
      (request) => ['fetch', 'xhr'].includes(request.resourceType()) && !answered.has(request),
    );
    if (!open.length) return;
    await Promise.all(open.map((request) => request.response()));
    for (const request of open) answered.add(request);
    await nextFrames(page);
  }
}

export async function runClock(page: Page, ms: number) {
  await requestsAnswered(page);
  await page.clock.runFor(ms);
}

export async function skipClock(page: Page, time: number | string) {
  await requestsAnswered(page);
  await page.clock.fastForward(time);
}
