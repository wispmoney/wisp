import type {Locator, Page} from '@playwright/test';

import {TODAY, shopRow} from '../../data/test-bank-data.data';
import {categorizeWalk, expect, test, transactionRow} from '../../fixtures';
import {animationsSettled, boxOf} from '../../utils/layout';
import {coloursIn} from '../../utils/pixels';

const A_TENTH = 25.5;
const STEPS = 20;
const WHOLE_PIXELS_EVERY = 8;

test.beforeEach(async ({page, bankData}) => {
  await bankData({
    accounts: [
      {
        transactions: Array.from({length: 40}, (_, index) =>
          shopRow(index, `2026-11-${String(10 - Math.floor(index / 5)).padStart(2, '0')}`, {
            description: `Example Market ${index + 1}`,
            category: 'NEEDS_REVIEW',
            categorySuggestions: ['GROCERIES', 'SHOPPING', 'EATING_OUT'],
          }),
        ),
      },
    ],
  });
  await page.clock.setFixedTime(TODAY);
});

const viewOf = (inside: Locator) =>
  inside.evaluate((element) => {
    let view = element.parentElement!;
    while (
      !/auto|scroll/.test(getComputedStyle(view).overflowY) ||
      view.scrollHeight <= view.clientHeight
    )
      view = view.parentElement!;
    return {y: view.getBoundingClientRect().y, scrollTop: view.scrollTop};
  });

async function changeAboveEdge(page: Page, pinned: Locator, turn: number) {
  const {y} = await viewOf(pinned);
  const {x} = await boxOf(pinned);
  const dots = await page.evaluate(() => devicePixelRatio);
  const top = Math.floor(y / WHOLE_PIXELS_EVERY) * WHOLE_PIXELS_EVERY;
  const clip = {x: Math.ceil(x), y: top, width: 240, height: WHOLE_PIXELS_EVERY};
  const rowsToEdge = Math.floor(y * dots) - top * dots + 1;
  const edge = async () =>
    (await coloursIn(page, clip)).slice(0, Math.round(clip.width * dots) * rowsToEdge);
  const before = await edge();
  const places = new Set<number>();
  let change = 0;
  for (let step = 0; step < STEPS; step++) {
    await page.mouse.wheel(0, turn);
    const now = await edge();
    places.add((await viewOf(pinned)).scrollTop);
    for (const [i, pixel] of now.entries())
      for (const [at, channel] of pixel.entries())
        change = Math.max(change, Math.abs(channel - before[i][at]));
  }
  expect(places.size).toBeGreaterThan(STEPS / 2);
  return change;
}

for (const {viewport, deviceScaleFactor} of [
  {viewport: {width: 412, height: 915}, deviceScaleFactor: 2.625},
  {viewport: {width: 1440, height: 900}, deviceScaleFactor: 1.25},
])
  test.describe(`on a ${viewport.width}px screen with ${deviceScaleFactor} dots per pixel`, () => {
    test.use({viewport, deviceScaleFactor});

    test('nothing shows above the slim bar of Categorize as the categories scroll', async ({
      page,
    }) => {
      await page.goto('/transactions?uncategorized=true&oneByOne=true');
      const walk = categorizeWalk(page);
      await walk.allCategories.click();
      await expect(walk.search).toBeVisible();
      await walk.categories.hover();
      await page.mouse.wheel(0, 2000);
      await expect(walk.slimBar).toHaveCSS('opacity', '1');
      await animationsSettled(walk.root);
      expect(await changeAboveEdge(page, walk.slimBar, -7)).toBeLessThan(A_TENTH);
    });

    test('nothing shows above the search of Transactions as the rows scroll', async ({page}) => {
      await page.goto('/transactions');
      const row = transactionRow(page, 'Example Market 3').root;
      await expect(row).toBeVisible();
      await row.hover();
      await page.mouse.wheel(0, 400);
      const search = page.getByRole('searchbox', {name: 'Search transactions'});
      await expect.poll(async () => (await viewOf(search)).scrollTop).toBeGreaterThan(300);
      await animationsSettled(page.getByRole('main'));
      expect(await changeAboveEdge(page, search, 7)).toBeLessThan(A_TENTH);
    });
  });
