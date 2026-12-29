import type {Page} from '@playwright/test';

import {OCTOBER_NOW, lateSavingsHome} from '../data/home-bank-data.data';
import {expect, test} from '../fixtures';
import {outlineFaults} from './focus';
import {animationsSettled, atLargeText, atUsualText, expectLoaded} from './layout';

const TEXT = {usual: atUsualText, '150%': atLargeText};
const SIZES = [320, 390, 834, 1440].flatMap((width) =>
  Object.entries(TEXT).map(([text, at]) => ({width, text, at})),
);

export function testWholeOutlines(
  screens: Record<string, {least: number; open: (page: Page) => Promise<void>}>,
) {
  for (const {width, text, at} of SIZES)
    for (const [screen, {least, open}] of Object.entries(screens))
      test(`at ${width}px and ${text} text, every control on ${screen} shows Wisp's whole outline, at rest and after scrolling`, async ({
        page,
        bankData,
      }) => {
        test.slow();
        await page.setViewportSize({width, height: 700});
        await page.clock.setFixedTime(OCTOBER_NOW);
        for (const bank of lateSavingsHome()) await bankData(bank);
        await open(page);
        await expectLoaded(page);
        await animationsSettled(page.locator('body'));
        await at(page, async () => {
          const {seen, faults} = await outlineFaults(page, 40);
          expect(faults).toEqual([]);
          expect(seen).toBeGreaterThanOrEqual(least);
        });
      });
}
