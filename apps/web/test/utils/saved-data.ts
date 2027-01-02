import type {Page} from '@playwright/test';

import {API_URL, expect, test} from '../fixtures';

export const SAVED_DATA_KEY = 'wisp-offline-cache';

export type SavedData = {
  timestamp: number;
  clientState: {queries: {queryKey: string[]; state: {dataUpdatedAt: number; data?: unknown}}[]};
};

export const readSavedData = (page: Page) =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? 'null') as SavedData | null,
    SAVED_DATA_KEY,
  );

export const waitForSavedData = (page: Page) =>
  expect.poll(async () => !!(await readSavedData(page))).toBe(true);

// Base UI: an open modal hides the header status from assistive tech but not from sight.
export const offlineStatus = (page: Page) =>
  page.getByRole('status', {includeHidden: true}).filter({hasText: /^Offline/, visible: true});

export const outdatedStatus = (page: Page) =>
  page.getByRole('status').filter({hasText: /^Couldn't update/, visible: true});

export const unreachableHeading = (page: Page) =>
  page.getByRole('heading', {name: "Can't reach Wisp"});

export const serverSessionStatus = async (page: Page) =>
  (await page.request.get(`${API_URL}/accounts/me`)).status();

export function logOutOnServer(page: Page) {
  return page.request.post(`${API_URL}/auth/logout`, {
    headers: {Origin: new URL(page.url()).origin},
  });
}

const OFFLINE_SHELL_MS = 15_000;

export async function waitForOfflineShell(page: Page) {
  const running = test.info();
  running.setTimeout(running.timeout + OFFLINE_SHELL_MS);
  await expect
    .poll(() => page.evaluate(() => !!navigator.serviceWorker.controller), {
      timeout: OFFLINE_SHELL_MS,
    })
    .toBe(true);
}

export const flushPersistence = (page: Page) => page.clock.runFor(1000);

export const readTabStorage = (page: Page) =>
  page.evaluate(() => JSON.stringify({...sessionStorage}));

export const refocus = (page: Page) =>
  page.evaluate(() => {
    for (const state of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', {value: state, configurable: true});
      window.dispatchEvent(new Event('visibilitychange'));
    }
  });
