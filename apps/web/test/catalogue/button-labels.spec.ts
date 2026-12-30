import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {atLargeText, atUsualText} from '../utils/layout';

for (const width of [390, 1200])
  test(`at ${width}px a shorter label and the circle of a waiting button stand in the middle of the width the button keeps`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page, {sections: ['buttons']});
    for (const inText of [atUsualText, atLargeText])
      await inText(page, async () => {
        for (const [name, part] of [
          ['soft-failed', 'span:text-is("Try again")'],
          ['soft-busy', 'svg'],
          ['text-busy', 'svg'],
        ]) {
          const button = page.locator(`[data-sample="${name}"]`);
          const offCentre = await button.locator(part).evaluate((shown) => {
            const middle = ({left, right}: DOMRect) => (left + right) / 2;
            const range = document.createRange();
            range.selectNode(shown);
            const words = shown.closest('button')!;
            return middle(range.getBoundingClientRect()) - middle(words.getBoundingClientRect());
          });
          expect(Math.abs(offCentre), name).toBeLessThan(1);
        }
      });
  });
