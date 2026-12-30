import {type Locator, expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {atLargeText, atUsualText, boxOf} from '../utils/layout';

const SAMPLES = [
  'primary-failed',
  'soft',
  'link-text',
  'link-text-wrapped',
  'link-words',
  'text-busy-start',
  'note',
  'nav-item',
  'select-field-icon',
  'tabs-alert',
];

const middlesApart = (sample: Locator) =>
  sample.evaluate((element) => {
    const icon = element.querySelector('svg')!;
    const line = icon.closest('button, a, [role=tab]') ?? element;
    const isNearIcon = (words: Range) =>
      [...words.getClientRects()].some(
        ({width, top, bottom}) =>
          width > 1 &&
          top < icon.getBoundingClientRect().bottom &&
          bottom > icon.getBoundingClientRect().top,
      );
    const texts = document.createTreeWalker(line, NodeFilter.SHOW_TEXT);
    const beside: Text[] = [];
    while (texts.nextNode()) {
      const words = document.createRange();
      words.selectNodeContents(texts.currentNode);
      if (isNearIcon(words)) beside.push(texts.currentNode as Text);
    }
    const last = beside[beside.length - 1];
    const foot = document.createElement('span');
    foot.style.cssText = 'display: inline-block; width: 0; height: 0';
    last.after(foot);
    const baseline = foot.getBoundingClientRect().bottom;
    foot.remove();
    const {top, height} = icon.getBoundingClientRect();
    const capitals = parseFloat(getComputedStyle(last.parentElement!).fontSize) * 0.71;
    return top + height / 2 - (baseline - capitals / 2);
  });

for (const {size, atSize} of [
  {size: 'usual', atSize: atUsualText},
  {size: 'larger', atSize: atLargeText},
])
  test(`at ${size} text, an icon beside words stands on the middle of their capitals`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 1280, height: 900});
    await openCatalogue(page, {sections: ['buttons', 'navigation', 'select-fields', 'tabs']});
    await atSize(page, async () => {
      for (const name of SAMPLES)
        expect
          .soft(Math.abs(await middlesApart(page.locator(`[data-sample="${name}"]`).first())), name)
          .toBeLessThan(0.15);
    });
  });

test('a key hint that is hidden on a phone takes no room in its button', async ({page}) => {
  await page.setViewportSize({width: 390, height: 844});
  await openCatalogue(page, {sections: ['layers']});
  await page.locator('[data-sample="tall-open"]').click();
  for (const name of ['Previous', 'Next']) {
    const button = page.getByRole('dialog').getByRole('button', {name});
    await expect(button.locator('[data-key-hint]')).toBeHidden();
    const {width} = await boxOf(button);
    await button.evaluate((element) => {
      const hint = element.querySelector('[data-key-hint]')!;
      [...element.children].find((part) => part.contains(hint))!.remove();
    });
    expect((await boxOf(button)).width, name).toBe(width);
  }
});
