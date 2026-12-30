import {type Page, expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {animationsSettled, atLargeText, boxOf} from '../utils/layout';
import {watchSteps} from '../utils/steps';

const SCREENS = {phone: {width: 390, height: 844}, wide: {width: 1280, height: 900}};

const openSteps = (page: Page) =>
  openCatalogue(page, {sections: ['layers', 'choices', 'property-rows']});

const layer = (page: Page) => page.locator('[data-layer]');

test('in a window under 300 px high, a tall layer shows its whole step as it scrolls', async ({
  page,
}) => {
  await page.setViewportSize({width: 320, height: 256});
  await openSteps(page);
  await page.locator('[data-sample="tall-open"]').click();
  await animationsSettled(layer(page));
  const step = layer(page).locator('[data-step]');
  await expect(step).toBeInViewport();
  await step.hover();
  await page.mouse.wheel(0, 5000);
  await expect(layer(page).getByRole('button', {name: 'Next'})).toBeInViewport({ratio: 0.9});
});

for (const [name, viewport] of Object.entries(SCREENS))
  test.describe(`on a ${name} screen`, () => {
    test.use({viewport});

    test('a tall layer keeps its size from step to step, moves the next step in from the right and the previous one from the left, and closes on a press outside', async ({
      page,
    }) => {
      await openSteps(page);
      await page.locator('[data-sample="tall-open"]').click();
      await animationsSettled(layer(page));
      const before = await boxOf(layer(page));
      const next = layer(page).getByRole('button', {name: 'Next'});
      const place = await boxOf(next);
      const seen = await watchSteps(layer(page));
      const previous = layer(page).getByRole('button', {name: 'Previous'});
      const moves = [
        {press: next, shows: 'City Transit', from: 'right'},
        {press: previous, shows: 'Example Shop', from: 'left'},
        {press: next, shows: 'City Transit', from: 'right'},
        {press: next, shows: 'Example Café', from: 'right'},
        {press: previous, shows: 'City Transit', from: 'left'},
      ];
      for (const {press, shows} of moves) {
        await press.click();
        await expect(layer(page).getByText(shows, {exact: true})).toBeVisible();
      }
      await animationsSettled(layer(page));
      expect(await seen()).toEqual({from: moves.map(({from}) => from), most: 1});
      expect(await boxOf(layer(page))).toEqual(before);
      expect(await boxOf(next)).toEqual(place);
      await page.mouse.click(5, 3);
      await expect(layer(page)).toHaveCount(0);
      await expect(page.locator('[data-sample="tall-open"]')).toBeFocused();
    });

    test('a new step opens at its top, and a step seen before where it was scrolled, going back and on', async ({
      page,
    }) => {
      await page.setViewportSize({...viewport, height: 400});
      await openSteps(page);
      await page.locator('[data-sample="tall-open"]').click();
      await animationsSettled(layer(page));
      const step = layer(page).locator('[data-step]');
      const start = (await boxOf(step)).y;
      await step.hover();
      await page.mouse.wheel(0, 120);
      await expect.poll(async () => (await boxOf(step)).y).toBeCloseTo(start - 120, 0);
      const next = layer(page).getByRole('button', {name: 'Next'});
      await next.click();
      await expect(step).toContainText('City Transit');
      expect((await boxOf(step)).y).toBeCloseTo(start, 0);
      await layer(page).getByRole('button', {name: 'Previous'}).click();
      await expect(step).toContainText('Example Shop');
      expect((await boxOf(step)).y).toBeCloseTo(start - 120, 0);
      await next.click();
      await expect(step).toContainText('City Transit');
      expect((await boxOf(step)).y).toBeCloseTo(start, 0);
      await next.click();
      await expect(step).toContainText('Example Café');
      expect((await boxOf(step)).y).toBeCloseTo(start, 0);
      await animationsSettled(layer(page));
      await step.hover();
      await page.mouse.wheel(0, 90);
      await expect.poll(async () => (await boxOf(step)).y).toBeCloseTo(start - 90, 0);
      await layer(page).getByRole('button', {name: 'Previous'}).click();
      await expect(step).toContainText('City Transit');
      await next.click();
      await expect(step).toContainText('Example Café');
      expect((await boxOf(step)).y).toBeCloseTo(start - 90, 0);
    });

    test('lines unfold in place and take what follows along, and folded lines hold no focus', async ({
      page,
    }) => {
      await openSteps(page);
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
      await openSteps(page);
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
    await openSteps(page);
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
  await openSteps(page);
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

test('a step under the first one comes from the right, also when opened again, and the first from the left', async ({
  page,
}) => {
  await openSteps(page);
  const demo = page.locator('[data-sample="steps-under"]');
  const seen = await watchSteps(demo);
  for (const name of ['Category', 'Dates', 'Category']) {
    await demo.getByRole('button', {name, exact: true}).click();
    await demo.getByRole('button', {name: 'Back to Filters'}).click();
  }
  await animationsSettled(demo);
  expect(await seen()).toEqual({
    from: ['right', 'left', 'right', 'left', 'right', 'left'],
    most: 1,
  });
});

test('a step takes the place of the last one without moving under reduced motion', async ({
  page,
}) => {
  await page.emulateMedia({reducedMotion: 'reduce'});
  await openSteps(page);
  const demo = page.locator('[data-sample="step-movement"]');
  await demo.getByRole('button', {name: 'Next step'}).click();
  await expect(demo.locator('[data-step]')).toHaveText('City Transit');
  await expect(demo.locator('[data-step]')).toHaveCSS('animation-name', 'none');
  await demo.getByRole('button', {name: 'Previous step'}).click();
  await expect(demo.locator('[data-step]')).toHaveText('Example Shop');
  await expect(demo.locator('[data-step]')).toHaveCSS('animation-name', 'none');
});

test('a title longer than two lines shows two of them, with room for tall letters and nothing of the third', async ({
  page,
}) => {
  await page.setViewportSize({width: 320, height: 900});
  await openSteps(page);
  const titles = page.locator('[data-sample="identity-cut"]').getByRole('heading');
  await expect(titles).toHaveCount(2);
  const check = async () => {
    for (const title of await titles.all()) {
      const {above, below, line} = await title.evaluate((heading) => {
        const words = document.createRange();
        words.selectNodeContents(
          document.createTreeWalker(heading, NodeFilter.SHOW_TEXT).nextNode()!,
        );
        const tops = [...new Set([...words.getClientRects()].map(({top}) => Math.round(top)))];
        const box = heading.getBoundingClientRect();
        const size = parseFloat(getComputedStyle(heading).fontSize);
        const lines = tops.filter((top) => top > box.top - 1).sort((one, other) => one - other);
        return {
          above: (lines[0] - box.top) / size,
          below: (lines[2] - box.bottom) / size,
          line: (lines[1] - lines[0]) / size,
        };
      });
      expect(above).toBeGreaterThan(0.2);
      expect(below).toBeGreaterThan(0.3);
      expect(line).toBeLessThan(1.5);
    }
  };
  await check();
  await atLargeText(page, check);
});
