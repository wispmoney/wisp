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
    for (const sample of ['tabs', 'tabs-wrap', 'tabs-pairs', 'tabs-strip'])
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
    test(`at ${width}px, the sign of something late stands between the chosen tab and its own tab's name, at ${text} text`, async ({
      page,
    }) => {
      await page.setViewportSize({width, height: 900});
      await openCatalogue(page, {sections: ['tabs']});
      await atText(page, async () => {
        const tabs = page.locator('[data-sample="tabs-alert"]').getByRole('tab');
        const chosen = await boxOf(tabs.and(page.locator('[aria-selected="true"]')));
        const sign = await boxOf(tabs.locator('svg'));
        const name = await tabs.filter({has: page.locator('svg')}).evaluate((tab) => {
          const words = document.createRange();
          words.selectNodeContents(tab.querySelector('span')!.lastChild!);
          return words.getBoundingClientRect().x;
        });
        expect(sign.x).toBeGreaterThanOrEqual(chosen.x + chosen.width);
        expect(sign.x + sign.width).toBeLessThanOrEqual(name + 0.5);
      });
    });
