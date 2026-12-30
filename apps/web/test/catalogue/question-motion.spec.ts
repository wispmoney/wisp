import {type Page, expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {
  recordLayer,
  recordedLayerFrames,
  settledLayerFrames,
  topsAfterRelease,
} from '../utils/layer-frames';
import {dragFingerDown} from '../utils/layout';

const question = (page: Page) => page.getByRole('alertdialog', {name: 'Log out other devices'});
const popups = (page: Page) => page.locator('[data-layer]');
const opener = (page: Page) => page.locator('[data-sample="running-open"]');

type Frame = Awaited<ReturnType<typeof recordedLayerFrames>>[number];
const between = (value: number, one: number, other: number) =>
  value > Math.min(one, other) + 0.01 && value < Math.max(one, other) - 0.01;

for (const {width, height, onItsWay, stands} of [
  {
    width: 390,
    height: 844,
    onItsWay: ({top, opacity}: Frame, rest: Frame) => between(top, rest.top, 844) && opacity === 1,
    stands: () => true,
  },
  {
    width: 1480,
    height: 900,
    onItsWay: ({opacity}: Frame) => between(opacity, 0, 1),
    stands: ({top}: Frame, rest: Frame) => top === rest.top,
  },
])
  test(`at ${width}px a question that is there only while it is open comes in and goes away in the same way, with its words`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height});
    await openCatalogue(page, {sections: ['failures']});
    await recordLayer(page);
    await opener(page).click();
    const opening = await settledLayerFrames(page);
    const rest = opening[opening.length - 1];
    expect(opening.some((frame) => onItsWay(frame, rest))).toBe(true);
    expect(opening.filter((frame) => !stands(frame, rest))).toEqual([]);

    await recordLayer(page);
    await question(page).getByRole('button', {name: 'Close'}).click();
    await expect(popups(page)).toHaveCount(0);
    const closing = await recordedLayerFrames(page);
    expect(closing.some((frame) => onItsWay(frame, rest))).toBe(true);
    expect(closing.filter((frame) => !stands(frame, rest))).toEqual([]);
    expect([...new Set(closing.map(({words}) => words))]).toEqual([rest.words]);
    await expect(opener(page)).toBeFocused();
  });

test('with reduced motion a question is there at once, and gone at once', async ({page}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await page.setViewportSize({width: 390, height: 844});
  await openCatalogue(page, {sections: ['failures']});
  await recordLayer(page);
  await opener(page).click();
  await settledLayerFrames(page);
  await question(page).getByRole('button', {name: 'Close'}).click();
  await expect(popups(page)).toHaveCount(0);
  const frames = await recordedLayerFrames(page);
  expect(new Set(frames.map(({top}) => top)).size).toBe(1);
});

test.describe('by touch', () => {
  test.use({viewport: {width: 390, height: 844}, hasTouch: true});

  test('a sheet pulled down goes on down from where the finger lets go', async ({page}) => {
    await openCatalogue(page, {sections: ['layers']});
    await recordLayer(page);
    await page.locator('[data-sample="tall-open"]').click();
    const rest = (await settledLayerFrames(page)).pop()!;
    await recordLayer(page);
    await dragFingerDown(page, {x: 195, y: rest.top + 10}, 400);
    await expect(popups(page)).toHaveCount(0);
    const leaving = await topsAfterRelease(page, rest.top + 360);
    expect(leaving.some((top) => top > leaving[0] + 1 && top < 843)).toBe(true);
    expect(Math.max(...leaving)).toBeLessThanOrEqual(844);
  });
});
