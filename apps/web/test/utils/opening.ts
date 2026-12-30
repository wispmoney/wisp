import {type Locator, type Page, expect} from '@playwright/test';

import {holdRequests} from './api-mocks';
import {nextFrames} from './bank-refresh';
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
  await expect.poll(() => page.evaluate(() => document.fonts.status)).toBe('loaded');
  await nextFrames(page);
  return release;
}

const MOST_MOVED = 1;
const AS_HIGH_AS_THEIR_WORDS = [
  'bone-row',
  'group-heading',
  'bank-label',
  'section',
  'first-row',
  'mix',
];
const AS_WIDE = ['tab-pill'];

const lookOf = async (part: Locator, name: string) => {
  await expect(part, name).toBeVisible();
  let box: Awaited<ReturnType<Locator['boundingBox']>> = null;
  await expect.poll(async () => (box = await part.boundingBox())).not.toBeNull();
  const {x, y, width, height} = box!;
  return {
    place: [
      x,
      y,
      ...(AS_HIGH_AS_THEIR_WORDS.includes(name) ? [] : [height]),
      ...(AS_WIDE.includes(name) ? [width] : []),
    ],
    fill: await part.evaluate((element) => getComputedStyle(element).backgroundColor),
  };
};

const looksOf = async (parts: Record<string, Locator>) =>
  Object.fromEntries(
    await Promise.all(
      Object.entries(parts).map(async ([name, part]) => [name, await lookOf(part, name)] as const),
    ),
  );

export async function takesPlaceOf(drawn: Record<string, Locator>, real: Record<string, Locator>) {
  const before = await looksOf(drawn);
  return async (names = Object.keys(real)) => {
    const after = await looksOf(Object.fromEntries(names.map((name) => [name, real[name]])));
    const changed = names.filter(
      (name) =>
        after[name].fill !== before[name].fill ||
        after[name].place.some(
          (place, at) => Math.abs(place - before[name].place[at]) > MOST_MOVED,
        ),
    );
    expect(changed.map((name) => ({name, drawn: before[name], real: after[name]}))).toEqual([]);
  };
}

export async function recordTops(part: Locator) {
  await part.evaluate((element) => {
    const tops = new Set<number>();
    Object.assign(window, {__tops: tops});
    const look = () => {
      if (!element.isConnected) return;
      tops.add(Math.round(element.getBoundingClientRect().y));
      requestAnimationFrame(look);
    };
    look();
  });
  return () => part.page().evaluate(() => [...(window as unknown as {__tops: Set<number>}).__tops]);
}
