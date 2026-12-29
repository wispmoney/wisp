import {type Locator, type Page, type Request, expect} from '@playwright/test';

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

export async function pauseInstalledClock(page: Page) {
  await page.clock.pauseAt(new Date((await page.evaluate(() => Date.now())) + 1_000));
}

/** TanStack Query: waits seconds between the tries of a read that fails. Needs an installed clock. */
export async function pastTheRetries(page: Page, failure: Locator) {
  await expect
    .poll(async () => {
      await page.clock.fastForward(2_000);
      return failure.count();
    })
    .toBe(1);
}

export async function expectLockedOnPausedClock(
  page: Page,
  control: Locator,
  attribute: 'aria-busy' | 'aria-disabled',
) {
  for (let step = 0; step < 15; step++) {
    await page.clock.runFor(20);
    await expect(control).toHaveAttribute(attribute, 'true');
  }
}
