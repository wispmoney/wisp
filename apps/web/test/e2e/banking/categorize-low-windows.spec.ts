import type {Page} from '@playwright/test';

import {TODAY, shopRow} from '../../data/test-bank-data.data';
import {categorizeWalk, expect, test} from '../../fixtures';
import {animationsSettled, atLargeText, atUsualText, boxOf} from '../../utils/layout';
import {coloursIn} from '../../utils/pixels';

test.beforeEach(async ({page, bankData}) => {
  const row = (index: number, bookingDate: string, description: string) =>
    shopRow(index, bookingDate, {
      description,
      category: 'NEEDS_REVIEW',
      categorySuggestions: ['GROCERIES', 'SHOPPING', 'EATING_OUT'],
    });
  await bankData({
    accounts: [
      {
        transactions: [
          row(0, '2026-11-10', 'Example Market'),
          row(1, '2026-11-09', 'Example Market'),
          row(2, '2026-11-08', 'City Transit'),
        ],
      },
    ],
  });
  await page.clock.setFixedTime(TODAY);
});

const A_TENTH = 25.5;

async function openWalk(page: Page, viewport: {width: number; height: number}) {
  await page.setViewportSize(viewport);
  await page.goto('/transactions?uncategorized=true&oneByOne=true');
  const walk = categorizeWalk(page);
  await expect(walk.merchant('Example Market')).toBeVisible();
  await animationsSettled(walk.root);
  return walk;
}

for (const {viewport, at, text} of [
  {viewport: {width: 320, height: 568}, at: atLargeText, text: '150%'},
  {viewport: {width: 844, height: 390}, at: atUsualText, text: 'usual'},
])
  test(`in a window ${viewport.width} by ${viewport.height} px at ${text} text, a step opens with a category in sight, and the slim bar shows the whole reason`, async ({
    page,
  }) => {
    const walk = await openWalk(page, viewport);
    await at(page, async () => {
      await expect(walk.onTop(/^Groceries/)).toBeInViewport({ratio: 0.9});
      await walk.payments.click();
      const ticks = walk.root
        .getByRole('group', {name: 'Payments', exact: true})
        .getByRole('checkbox');
      for (const tick of await ticks.all()) await tick.click();
      await page.mouse.wheel(0, 2000);
      await expect(walk.slimBar).toHaveCSS('opacity', '1');
      const reason = walk.slimBar.getByText('Tick a payment first');
      expect(
        await reason.evaluate(({scrollWidth, clientWidth}) => scrollWidth <= clientWidth),
      ).toBe(true);
    });
  });

for (const viewport of [
  {width: 320, height: 256},
  {width: 568, height: 290},
])
  test(`in a window ${viewport.width} by ${viewport.height} px, a step scrolls whole from its name to its last category, and the next one starts at its top`, async ({
    page,
  }) => {
    const walk = await openWalk(page, viewport);
    await expect(walk.merchant('Example Market')).toBeInViewport();
    await walk.header.hover();
    await page.mouse.wheel(0, 40);
    await expect(walk.amount).toBeInViewport({ratio: 0.9});
    await page.mouse.wheel(0, 2000);
    await expect(walk.allCategories).toBeInViewport({ratio: 0.9});
    await expect(walk.skip).toBeInViewport({ratio: 0.9});
    await walk.skip.click();
    await expect(walk.merchant('City Transit')).toBeInViewport({ratio: 0.9});
  });

test('a step starts at its top, also when Skip follows right after All categories', async ({
  page,
}) => {
  const walk = await openWalk(page, {width: 390, height: 844});
  await atLargeText(page, async () => {
    const start = await boxOf(walk.header);
    await walk.allCategories.click();
    await expect.poll(async () => (await boxOf(walk.header)).y).toBeLessThan(start.y);
    await walk.skip.click();
    await expect(walk.merchant('City Transit')).toBeVisible();
    await animationsSettled(walk.root);
    expect((await boxOf(walk.header)).y).toBe(start.y);
  });
});

for (const {viewport, deviceScaleFactor} of [
  {viewport: {width: 412, height: 915}, deviceScaleFactor: 2.625},
  {viewport: {width: 1440, height: 900}, deviceScaleFactor: 1.25},
])
  test.describe(`on a ${viewport.width}px screen with ${deviceScaleFactor} dots per pixel`, () => {
    test.use({viewport, deviceScaleFactor});

    test('no category shows between the slim bar and the line above it as the list scrolls', async ({
      page,
    }) => {
      const walk = await openWalk(page, viewport);
      await walk.allCategories.click();
      await expect(walk.search).toBeVisible();
      await walk.categories.hover();
      await page.mouse.wheel(0, 2000);
      await expect(walk.slimBar).toHaveCSS('opacity', '1');
      await animationsSettled(walk.root);
      const bar = await boxOf(walk.slimBar);
      const clip = {x: bar.x + 24, y: bar.y - 1, width: bar.width - 48, height: 3};
      const edge = await coloursIn(page, clip);
      const start = await boxOf(walk.categories);
      for (let turn = 0; turn < 12; turn++) {
        await page.mouse.wheel(0, -11);
        const now = await coloursIn(page, clip);
        const changes = now.flatMap((pixel, i) =>
          pixel.map((channel, at) => Math.abs(channel - edge[i][at])),
        );
        expect(Math.max(...changes)).toBeLessThan(A_TENTH);
      }
      expect((await boxOf(walk.categories)).y).toBeGreaterThan(start.y + 60);
    });
  });
