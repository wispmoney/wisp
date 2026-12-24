import {type Page, expect, test} from '@playwright/test';

import {animationsSettled, boxOf} from '../utils/layout';

const SCREENS = {phone: {width: 390, height: 844}, wide: {width: 1280, height: 900}};

async function openCatalogue(page: Page) {
  await page.goto('/catalogue.html?theme=light');
  await expect(page.locator('[data-sample="tall-open"]')).toBeVisible();
}

const layer = (page: Page) => page.locator('[data-layer]');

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
