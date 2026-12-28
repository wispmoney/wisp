import {expect, test} from '@playwright/test';

import {openCatalogue} from '../utils/catalogue';
import {atLargeText, atUsualText} from '../utils/layout';

test('arrow keys choose a day beside, above or below, stop at the ends, and each day says its name', async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['day-grids']});
  const grid = page.locator('[data-sample="day-grid"]').getByRole('radiogroup');
  const chosen = grid.getByRole('radio', {checked: true});
  await expect(chosen).toHaveAccessibleName('25th');
  await chosen.focus();
  for (const [key, name] of [
    ['ArrowDown', '25th'],
    ['ArrowRight', '26th'],
    ['ArrowUp', '19th'],
    ['ArrowLeft', '18th'],
    ['End', '31st'],
    ['ArrowRight', '31st'],
    ['Home', '1st'],
    ['ArrowLeft', '1st'],
    ['ArrowDown', '8th'],
  ]) {
    await page.keyboard.press(key);
    await expect(chosen).toHaveAccessibleName(name);
    await expect(chosen).toBeFocused();
  }
  await page.keyboard.press('Shift+Tab');
  await page.keyboard.press('Tab');
  await expect(chosen).toBeFocused();
  await grid.getByRole('radio', {name: '3rd', exact: true}).click();
  await expect(chosen).toHaveAccessibleName('3rd');
});

test('where a choice saves at once, the arrows only move between days and Enter chooses one', async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['day-grids']});
  const grid = page.locator('[data-sample="day-grid-arrows"]').getByRole('radiogroup');
  const chosen = grid.getByRole('radio', {checked: true});
  await chosen.focus();
  await page.keyboard.press('ArrowRight');
  await expect(grid.getByRole('radio', {name: '13th'})).toBeFocused();
  await expect(chosen).toHaveAccessibleName('12th');
  await page.keyboard.press('Enter');
  await expect(chosen).toHaveAccessibleName('13th');
});

test('while saving, another day can be neither pressed nor reached with the arrows, and only the chosen day keeps its full colour', async ({
  page,
}) => {
  await openCatalogue(page, {sections: ['day-grids']});
  const grid = page.locator('[data-sample="day-grid-busy"]').getByRole('radiogroup');
  const chosen = grid.getByRole('radio', {checked: true});
  await chosen.focus();
  await page.keyboard.press('ArrowRight');
  await expect(chosen).toBeFocused();
  const other = grid.getByRole('radio', {name: '10th'});
  await expect(other).toHaveAttribute('aria-disabled', 'true');
  await expect(other).toHaveCSS('opacity', '0.5');
  await expect(chosen).toHaveCSS('opacity', '1');
});

for (const theme of ['light', 'dark'] as const)
  test(`in the ${theme} theme at 320px, every day has one size from 38px wide and its number whole`, async ({
    page,
  }) => {
    await page.setViewportSize({width: 320, height: 900});
    await openCatalogue(page, {sections: ['day-grids'], theme});
    const days = page.locator('[data-sample="day-grid"] [data-day]');
    for (const at of [atUsualText, atLargeText])
      await at(page, async () => {
        const sizes = await days.evaluateAll((all) =>
          all.map((day) => {
            const {width, height} = day.getBoundingClientRect();
            return {width, height, isCut: day.scrollWidth > day.clientWidth};
          }),
        );
        expect(sizes).toHaveLength(31);
        expect(sizes.filter(({isCut}) => isCut)).toEqual([]);
        expect(Math.min(...sizes.map(({width}) => width))).toBeGreaterThanOrEqual(38);
        expect(Math.min(...sizes.map(({height}) => height))).toBeGreaterThanOrEqual(44);
        for (const side of ['width', 'height'] as const) {
          const all = sizes.map((size) => size[side]);
          expect(Math.max(...all) - Math.min(...all)).toBeLessThan(0.2);
        }
      });
  });
