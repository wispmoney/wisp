import {type Locator, type Page, expect} from '@playwright/test';

import {holdRequests} from './api-mocks';
import {boxOf} from './layout';
import {SAVED_DATA_KEY} from './saved-data';

export const MAIN_CODE = '**/assets/index-*.js';

export const openingFrame = (page: Page) => {
  const frame = page.locator('#opening');
  return {
    frame,
    part: (name: string) =>
      frame.locator(`[data-part="${name}"], [role="${name}"]`).filter({visible: true}).first(),
  };
};

export function countRequests(page: Page, url: string) {
  let count = 0;
  page.on('request', (request) => {
    if (request.url() === url) count++;
  });
  return () => count;
}

export async function saveAccountOnDevice(page: Page) {
  await page.goto('/');
  await expect
    .poll(() => page.evaluate((key) => localStorage.getItem(key) !== null, SAVED_DATA_KEY))
    .toBe(true);
}

export async function openBeforeCode(page: Page, address: string) {
  const release = await holdRequests(page, MAIN_CODE);
  await page.goto(address, {waitUntil: 'commit'});
  await expect(openingFrame(page).frame).toBeVisible();
  return release;
}

export async function takesPlaceOf(drawn: Record<string, Locator>, real: Record<string, Locator>) {
  const boxesOf = async (parts: Record<string, Locator>) =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(parts).map(async ([name, part]) => {
          const {x, y, height} = await boxOf(part);
          return [name, [x, y, height].map(Math.round)] as const;
        }),
      ),
    );
  const before = await boxesOf(drawn);
  return async () => expect(await boxesOf(real)).toEqual(before);
}

export const setTextSize = (page: Page, size: string) =>
  page.addInitScript((fontSize) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`html { font-size: ${fontSize}; }`);
    document.adoptedStyleSheets = [sheet];
  }, size);
