import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {atLargeText, atUsualText, boxOf, expectPressableAcross44px} from '../utils/layout';

for (const width of [320, 340, 390, 1440])
  test(`three choices keep their names inside their tabs at ${width}px, at usual and 150% text`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await openCatalogue(page, {sections: ['tabs']});
    const tabs = page.locator('[data-sample="tabs-three"]').getByRole('tab');
    const list = page.locator('[data-sample="tabs-three"]').getByRole('tablist');
    await expect(tabs).toHaveCount(3);
    for (const at of [atUsualText, atLargeText])
      await at(page, async () => {
        const within = await tabs.evaluateAll((all) =>
          all.map((tab) => {
            const range = document.createRange();
            range.selectNodeContents(tab);
            const [name, box] = [range.getBoundingClientRect(), tab.getBoundingClientRect()];
            return name.left >= box.left && name.right <= box.right;
          }),
        );
        expect(within).toEqual([true, true, true]);
        const [box, last] = [await boxOf(list), await boxOf(tabs.last())];
        expect(last.x + last.width).toBeLessThanOrEqual(box.x + box.width);
      });
  });

for (const width of [320, 1000])
  test(`at ${width}px on a touch screen, tabs on one line, on two and in a scrolled row take a press across 44 px`, async ({
    browser,
  }) => {
    const context = await browser.newContext({
      baseURL: test.info().project.use.baseURL,
      hasTouch: true,
      isMobile: true,
      viewport: {width, height: 900},
    });
    const page = await context.newPage();
    await openCatalogue(page, {sections: ['tabs']});
    for (const sample of ['tabs', 'tabs-wrap', 'tabs-pairs', 'tabs-strip', 'tabs-earlier'])
      await expectPressableAcross44px(
        page.locator(`[data-sample="${sample}"]`).getByRole('tablist'),
      );
    await context.close();
  });

for (const width of [320, 1000])
  for (const [text, atText] of [
    ['usual', atUsualText],
    ['150%', atLargeText],
  ] as const)
    test(`at ${width}px, the sign of something late stands behind its word, clear of the chosen tab, and moves no word, at ${text} text`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      await openCatalogue(page, {sections: ['tabs']});
      const wordsIn = (sample: string) =>
        page.locator(`[data-sample="${sample}"] [role="tablist"]`).evaluate((list) =>
          [...list.querySelectorAll('[role="tab"] > span')].map((name) => {
            const words = document.createRange();
            words.selectNodeContents(name.firstChild!);
            const {left, right} = words.getBoundingClientRect();
            const start = list.getBoundingClientRect().left;
            return {left: left - start, right: right - start};
          }),
        );
      await atText(page, async () => {
        const kinds = page.locator('[data-sample="tabs-alert"]').getByRole('tablist');
        const {x: start} = await boxOf(kinds);
        const sign = await boxOf(kinds.locator('svg'));
        const chosen = await boxOf(kinds.getByRole('tab', {name: 'Income'}));
        const words = await wordsIn('tabs-alert');
        expect(sign.width).toBe(16);
        expect(sign.x - start - words[0].right).toBeCloseTo(3, 0);
        expect(chosen.x - sign.x - sign.width).toBeGreaterThanOrEqual(7.5);
        expect(words).toEqual(await wordsIn('page-switch'));
      });
    });
