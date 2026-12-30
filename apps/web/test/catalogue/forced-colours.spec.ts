import {type Locator, expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {animationsSettled} from '../utils/layout';
import {toasts} from '../utils/toasts';

const linesOf = (part: Locator) =>
  part.evaluate((element) => {
    const paper = getComputedStyle(document.body).backgroundColor;
    const looks = [null, '::before', '::after'].map((pseudo) => getComputedStyle(element, pseudo));
    const widest = (kind: 'border-top' | 'outline') =>
      Math.max(
        ...looks.map((look) =>
          look.content === 'none' ||
          look.getPropertyValue(`${kind}-style`) === 'none' ||
          look.getPropertyValue(`${kind}-color`) === paper
            ? 0
            : parseFloat(look.getPropertyValue(`${kind}-width`)),
        ),
      );
    return {border: widest('border-top'), outline: widest('outline')};
  });

const edgeOf = async (part: Locator) => {
  await expect(part).toBeVisible();
  const {border, outline} = await linesOf(part);
  return Math.max(border, outline);
};

test.use({reducedMotion: 'reduce'});

for (const {width, tinted} of [
  {width: 390, tinted: ['icon-chosen']},
  {width: 1200, tinted: []},
])
  test(`at ${width}px in forced colours every filled control, sheet, dialog, tooltip and message has a thin edge, and focus a thicker one`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.emulateMedia({forcedColors: 'active'});
    await openCatalogue(page, {
      sections: [
        'notices',
        'choices',
        'switches',
        'fields',
        'tabs',
        'buttons',
        'icon-buttons',
        'lists',
        'layers',
        'dialogs',
        'tooltips',
      ],
    });
    const sample = (name: string) => page.locator(`[data-sample="${name}"]`);
    for (const control of [
      sample('choice-many-off').locator('[data-tick]'),
      sample('switch').locator('[data-switch-track]'),
      sample('field').locator('.field-ring'),
      sample('tabs').locator('[role=tablist] > span').last(),
      ...[
        'primary',
        'primary-locked',
        'primary-why-off',
        'negative',
        'quiet',
        'soft',
        'field-button',
        'field-button-active',
        'icon-soft',
        'chip',
        'chip-whole',
        ...tinted,
      ].map((name) => sample(name)),
    ])
      expect(await edgeOf(control), String(control)).toBe(1);
    for (const focused of ['primary-focus', 'negative-focus', 'quiet-focus', 'soft-focus'])
      expect((await linesOf(sample(focused))).outline, focused).toBeGreaterThanOrEqual(2);

    const layer = page.locator('[data-layer]');
    for (const opens of ['filters-open', 'dialog-open']) {
      await sample(opens).click();
      await animationsSettled(layer);
      expect(await edgeOf(layer), opens).toBe(1);
      await page.keyboard.press('Escape');
      await expect(layer).toHaveCount(0);
    }
    await sample('tooltip-open').hover();
    expect(await edgeOf(layer), 'tooltip').toBe(1);
    await sample('notice-failure-open').click();
    expect(await edgeOf(toasts(page))).toBe(1);
  });

test('in forced colours loading rows and amounts show no sample words', async ({page}) => {
  await page.emulateMedia({forcedColors: 'active'});
  await openCatalogue(page, {sections: ['lists', 'loading']});
  const words = page.locator('.word-bone');
  expect(await words.count()).toBeGreaterThan(0);
  const colours = await words.evaluateAll((all) =>
    all.map((word) => getComputedStyle(word, '::after').color),
  );
  expect([...new Set(colours)]).toEqual(['rgba(0, 0, 0, 0)']);
});

test('in forced colours every loading shape stands out from the page', async ({page}) => {
  await page.emulateMedia({forcedColors: 'active'});
  await openCatalogue(page, {
    sections: [
      'lists',
      'loading',
      'property-rows',
      'switch-rows',
      'outlines',
      'payment-calendar',
      'period-bars',
    ],
  });
  const shapes = page.locator('[class*="animate-breathe"]:not(.word-bone)');
  for (const kind of [
    page.locator('[data-sample="bones"]').locator(shapes),
    page.locator('[data-bar-bones]').locator(shapes),
    page.locator('[data-switch-bone]').and(shapes),
    page.locator('[data-sample="identity-loading"] [data-mark-room]').locator(shapes),
    page.locator('[data-sample="payment-calendar-waits"]').locator(shapes),
    page.locator('[data-sample="outline-totals"]').locator(shapes),
  ])
    await expect(kind.first(), String(kind)).toBeVisible();
  const unseen = await shapes.evaluateAll((all) => {
    const paper = getComputedStyle(document.body).backgroundColor;
    return all
      .filter((shape) => getComputedStyle(shape).backgroundColor === paper)
      .map((shape) => shape.getAttribute('class'));
  });
  expect(unseen).toEqual([]);
});
