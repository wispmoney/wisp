import {type Locator, type Page, expect} from '@playwright/test';

import {holdRequests} from './api-mocks';
import {SAVED_DATA_KEY} from './saved-data';

export const MAIN_CODE = '**/assets/index-*.js';

export const openingFrame = (page: Page) => {
  const frame = page.locator('#opening');
  return {
    frame,
    part: (name: string) =>
      frame
        .locator(`[data-part="${name}"], [role="${name}"], [data-${name}]`)
        .filter({visible: true})
        .first(),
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
  await page.evaluate(() => document.fonts.ready.then(() => undefined));
  return release;
}

const MOST_MOVED = 1;
const AS_HIGH_AS_ITS_WORDS = ['bone-row'];

export async function takesPlaceOf(drawn: Record<string, Locator>, real: Record<string, Locator>) {
  const boxesOf = async (parts: Record<string, Locator>) =>
    Object.fromEntries(
      await Promise.all(
        Object.entries(parts).map(async ([name, part]) => {
          await expect(part, name).toBeVisible();
          let box: Awaited<ReturnType<Locator['boundingBox']>> = null;
          await expect.poll(async () => (box = await part.boundingBox())).not.toBeNull();
          const {x, y, height} = box!;
          return [name, AS_HIGH_AS_ITS_WORDS.includes(name) ? [x, y] : [x, y, height]] as const;
        }),
      ),
    );
  const before = await boxesOf(drawn);
  return async (names = Object.keys(real)) => {
    const after = await boxesOf(Object.fromEntries(names.map((name) => [name, real[name]])));
    const moved = names.filter((name) =>
      after[name].some((place, at) => Math.abs(place - before[name][at]) > MOST_MOVED),
    );
    expect(moved.map((name) => ({name, drawn: before[name], real: after[name]}))).toEqual([]);
  };
}

export const setTextSize = (page: Page, size: string) =>
  page.addInitScript((fontSize) => {
    const sheet = new CSSStyleSheet();
    sheet.replaceSync(`html { font-size: ${fontSize}; }`);
    document.adoptedStyleSheets = [sheet];
  }, size);
