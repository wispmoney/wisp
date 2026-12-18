import type {Page} from '@playwright/test';

import {API_URL, expect} from '../fixtures';

export const SAVED_DATA_KEY = 'wisp-offline-cache';

export type SavedData = {
  timestamp: number;
  clientState: {queries: {queryKey: string[]; state: {dataUpdatedAt: number}}[]};
};

export const readSavedData = (page: Page) =>
  page.evaluate(
    (key) => JSON.parse(localStorage.getItem(key) ?? 'null') as SavedData | null,
    SAVED_DATA_KEY,
  );

/** The header status, which an open modal hides from assistive tech but not from sight. */
export const offlineStatus = (page: Page) =>
  page.getByRole('status', {includeHidden: true}).filter({hasText: /^Offline/, visible: true});

export const unreachableHeading = (page: Page) =>
  page.getByRole('heading', {name: "Can't reach Wisp"});

export const serverSessionStatus = async (page: Page) =>
  (await page.request.get(`${API_URL}/accounts/me`)).status();

export function logOutOnServer(page: Page) {
  return page.request.post(`${API_URL}/auth/logout`, {
    headers: {Origin: new URL(page.url()).origin},
  });
}

// Route components load as separate chunks; offline, only the service worker can serve them.
export const waitForOfflineShell = (page: Page) =>
  expect.poll(() => page.evaluate(() => !!navigator.serviceWorker.controller)).toBe(true);

/** Needs `clock.install()` before the page loads. */
export const flushPersistence = (page: Page) => page.clock.runFor(1000);

export const refocus = (page: Page) =>
  page.evaluate(() => {
    for (const state of ['hidden', 'visible']) {
      Object.defineProperty(document, 'visibilityState', {value: state, configurable: true});
      window.dispatchEvent(new Event('visibilitychange'));
    }
  });
