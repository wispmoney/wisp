import {type Page, expect, test} from '@playwright/test';

import {animationsSettled, boxOf} from '../utils/layout';

const SCREENS = {phone: {width: 390, height: 844}, wide: {width: 1280, height: 900}};

async function openCatalogue(page: Page) {
  await page.goto('/catalogue.html?theme=light');
  await expect(page.locator('[data-sample="tall-open"]')).toBeVisible();
}

const layer = (page: Page) => page.locator('[data-layer]');

test('in a window under 300 px high, a tall layer shows its whole step as it scrolls', async ({
  page,
}) => {
  await page.setViewportSize({width: 320, height: 256});
  await openCatalogue(page);
  await page.locator('[data-sample="tall-open"]').click();
  await animationsSettled(layer(page));
  const step = layer(page).locator('[data-step]');
  await expect(step).toBeInViewport();
  await step.hover();
  await page.mouse.wheel(0, 5000);
  await expect(layer(page).getByRole('button', {name: 'Next'})).toBeInViewport({ratio: 1});
});

for (const [name, viewport] of Object.entries(SCREENS))
  test.describe(`on a ${name} screen`, () => {
    test.use({viewport});

    test('a tall layer keeps its size from step to step, moves the step in, and closes on a press outside', async ({
      page,
    }) => {
      await openCatalogue(page);
      await page.locator('[data-sample="tall-open"]').click();
      await animationsSettled(layer(page));
      const before = await boxOf(layer(page));
      const next = layer(page).getByRole('button', {name: 'Next'});
      const place = await boxOf(next);
      await layer(page).evaluate((element: HTMLElement) => {
        const seen: string[] = [];
        Object.assign(window, {seen});
        element.addEventListener('animationstart', (event: AnimationEvent) => {
          if ((event.target as Element).matches('[data-step]')) seen.push(event.animationName);
        });
      });
      await next.click();
      await expect(layer(page).getByText('City Transit')).toBeVisible();
      await animationsSettled(layer(page));
      expect(await page.evaluate(() => (window as unknown as {seen: string[]}).seen)).toEqual([
        'enter',
      ]);
      expect(await boxOf(layer(page))).toEqual(before);
      expect(await boxOf(next)).toEqual(place);
      await page.mouse.click(5, 3);
      await expect(layer(page)).toHaveCount(0);
      await expect(page.locator('[data-sample="tall-open"]')).toBeFocused();
    });

    test('lines unfold in place and take what follows along, and folded lines hold no focus', async ({
      page,
    }) => {
      await openCatalogue(page);
      const demo = page.locator('[data-sample="unfold"]');
      const opener = demo.getByRole('button', {name: '3 payments'});
      const lines = demo.locator('#unfold-demo').getByRole('button');
      const height = (await boxOf(demo)).height;
      await opener.click();
      await expect(lines).toHaveCount(3);
      await animationsSettled(demo);
      const unfolded = height + (await boxOf(lines.first())).height * 3;
      expect((await boxOf(demo)).height).toBeCloseTo(unfolded, 0);
      await opener.click();
      await expect(lines).toHaveCount(0);
      expect((await boxOf(demo)).height).toBeCloseTo(height, 0);
    });

    test('a folded list opens in place without the keyboard, and typing finds the lines that stand above it', async ({
      page,
    }) => {
      await openCatalogue(page);
      const demo = page.locator('[data-sample="search-folded"]');
      await demo.evaluate((element) => element.scrollIntoView({block: 'center'}));
      const place = await boxOf(demo.getByRole('button', {name: 'All categories'}));
      await demo.getByRole('button', {name: 'All categories'}).click();
      const field = demo.getByRole('combobox', {name: 'Find category'});
      await animationsSettled(demo);
      expect((await boxOf(demo.locator('label'))).y).toBeCloseTo(place.y, 0);
      await expect(field).not.toBeFocused();
      const first = demo.getByRole('option', {name: 'Eating out'});
      await expect(first).toHaveCount(0);
      await field.fill('eat');
      await first.click();
      await expect(first).toHaveAttribute('aria-selected', 'true');
    });
  });

type Frame = {at: 'row' | 'field' | 'nothing'; icon: number; words: number; middle: number};

for (const [name, viewport] of Object.entries(SCREENS))
  test(`on a ${name} screen, the row becomes the search field where it stands, never empty in between`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    await openCatalogue(page);
    const demo = page.locator('[data-sample="search-folded"]');
    await demo.evaluate((element) => element.scrollIntoView({block: 'center'}));
    await demo.evaluate((element) => {
      const frames: Frame[] = [];
      Object.assign(window, {frames});
      const look = () => {
        const row = element.querySelector('[data-folded]');
        const field = element.querySelector('[data-field]');
        const [icon, words] = [
          (row ?? field)?.querySelector('svg'),
          row ? row.children[1] : field?.querySelector('input'),
        ];
        const place = row ? 'row' : 'field';
        const isSeen = [icon, words].every((part) =>
          part?.checkVisibility({opacityProperty: true}),
        );
        const mark = icon?.getBoundingClientRect() ?? new DOMRect();
        const text = words?.getBoundingClientRect() ?? new DOMRect();
        frames.push({
          at: isSeen ? place : 'nothing',
          icon: mark.x + mark.width / 2,
          words: text.x,
          middle: mark.y + mark.height / 2,
        });
        requestAnimationFrame(look);
      };
      look();
    });
    await demo.getByRole('button', {name: 'All categories'}).click();
    await expect(demo.getByRole('listbox')).toHaveCSS('opacity', '1');
    await animationsSettled(demo);
    const frames = await page.evaluate(() => (window as unknown as {frames: Frame[]}).frames);
    expect(new Set(frames.map(({at}) => at))).toEqual(new Set(['row', 'field']));
    const inField = frames.filter(({at}) => at === 'field');
    const row = frames[frames.length - inField.length - 1];
    const [first, last] = [inField[0], inField[inField.length - 1]];
    for (const part of ['icon', 'words', 'middle'] as const) {
      expect(Math.abs(first[part] - row[part]), `${part} as the row changes`).toBeLessThan(2);
      const span = [first[part], last[part]].sort((a, b) => a - b);
      for (const frame of inField) {
        expect(frame[part]).toBeGreaterThanOrEqual(span[0] - 0.5);
        expect(frame[part]).toBeLessThanOrEqual(span[1] + 0.5);
      }
    }
  });

test('a header that keeps its height holds the amount and the line under it in one place, however long the name', async ({
  page,
}) => {
  await openCatalogue(page);
  const placeOf = async (sample: string) => {
    const header = page.locator(`[data-sample="${sample}"]`);
    const [box, line] = [await boxOf(header), await boxOf(header.getByRole('button'))];
    return [box.height, line.y - box.y, line.height].map(Math.round);
  };
  expect(await placeOf('steady-long')).toEqual(await placeOf('steady'));
  expect(Math.round((await boxOf(page.locator('[data-sample="steady-loading"]'))).height)).toBe(
    (await placeOf('steady'))[0],
  );
  const low = page.locator('[data-sample="steady-low"]');
  await expect(low.locator('[data-mark-room]')).toBeHidden();
});

test('a step takes the place of the last one without moving under reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await openCatalogue(page);
  const demo = page.locator('[data-sample="step-movement"]');
  await demo.getByRole('button', {name: 'Next step'}).click();
  await expect(demo.locator('[data-step]')).toHaveText('City Transit');
  await expect(demo.locator('[data-step]')).toHaveCSS('animation-name', 'none');
});
