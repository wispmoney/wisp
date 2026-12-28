import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {boxOf} from '../utils/layout';
import {coloursIn} from '../utils/pixels';

const PARTS = ['slim-bar', 'step-top', 'toolbar', 'group', 'facts'];
const PLACES = [0, 0.3, 0.5, 0.8];
const LOUD = `
  [data-loud] { background: #0f0 !important }
  [data-sample] *, [data-sample] ::placeholder { color: transparent !important }
`;
const LEFT_EDGE = 40;
const A_TRACE = 4;

const loudness = ([red, green, blue]: number[]) => green - Math.max(red, blue);

for (const deviceScaleFactor of [1, 1.25, 1.5, 2, 2.625])
  test.describe(`with ${deviceScaleFactor} dots per pixel`, () => {
    test.use({deviceScaleFactor, viewport: {width: 412, height: 915}});

    for (const name of PARTS)
      test(`nothing shows through above or between what is pinned (${name})`, async ({page}) => {
        await openCatalogue(page, {sections: ['pinned-parts']});
        await page.addStyleTag({content: LOUD});
        const part = page.locator(`[data-sample="pinned-${name}"]`);
        await part.hover();
        await page.mouse.wheel(0, 800);
        const seen: number[] = [];
        for (const place of PLACES) {
          await part.evaluate((element, y) => (element.style.marginTop = `${y}px`), place);
          await page.mouse.wheel(0, -7);
          const pinnedTo = await part.evaluate((element) =>
            Math.max(
              ...[...element.querySelectorAll('*')]
                .filter((one) => getComputedStyle(one).position === 'sticky')
                .map((one) => one.getBoundingClientRect().bottom),
            ),
          );
          const {x, y} = await boxOf(part);
          const top = Math.ceil(y);
          const height = Math.floor(pinnedTo) - 1 - top;
          expect(height).toBeGreaterThan(10);
          const colours = await coloursIn(page, {x, y: top, width: LEFT_EDGE, height});
          seen.push(colours.reduce((most, colour) => Math.max(most, loudness(colour)), 0));
        }
        expect(Math.max(...seen)).toBeLessThan(A_TRACE);
      });
  });
