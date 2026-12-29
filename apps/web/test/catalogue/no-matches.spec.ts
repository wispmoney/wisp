import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {allOf, atLargeText, boxOf, stateLines} from '../utils/layout';

for (const width of [320, 390, 1440])
  test(`at ${width}px, usual and 150% text, a search without matches has its title in three lines at most, its help and its steps below each other from the left, without an icon`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page, {sections: ['empty']});
    const measure = async (at: string) => {
      for (const size of ['', 'list-'])
        for (const length of ['short', 'long', 'very-long']) {
          const name = `no-matches-${size}${length}`;
          const block = page.locator(`[data-sample="${name}"]`);
          const said = `${name}, ${at}`;
          await expect(block.locator('svg'), said).toHaveCount(0);
          const [title, help] = await allOf(block.getByRole('paragraph'));
          const lines = await title.evaluate((element) => {
            const {height} = element.getBoundingClientRect();
            const {lineHeight, paddingTop} = getComputedStyle(element);
            return Math.round((height - parseFloat(paddingTop)) / parseFloat(lineHeight));
          });
          expect(lines, said).toBeLessThanOrEqual(3);
          const [room, titleBox, helpBox, step] = await Promise.all(
            [block, title, help, block.getByRole('button').first()].map(boxOf),
          );
          const [stepWords] = await stateLines(block.getByRole('button').first());
          for (const x of [titleBox.x, helpBox.x, stepWords.left])
            expect(x, said).toBeCloseTo(room.x, 0);
          expect(helpBox.y, said).toBeGreaterThanOrEqual(titleBox.y + titleBox.height);
          expect(step.y, said).toBeGreaterThanOrEqual(helpBox.y + helpBox.height);
        }
    };
    await measure('usual text');
    await atLargeText(page, () => measure('150% text'));
  });
