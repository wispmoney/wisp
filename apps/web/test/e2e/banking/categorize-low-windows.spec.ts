import type {Page} from '@playwright/test';

import {TODAY, shopRow} from '../../data/test-bank-data.data';
import {categorizeWalk, expect, test} from '../../fixtures';
import {
  allOf,
  animationsSettled,
  atLargeText,
  atUsualText,
  boxOf,
  layoutShifts,
  scrolledToEnd,
} from '../../utils/layout';
import {pressUntil} from '../../utils/transaction-category';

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
        .getByRole('group', {name: 'Transactions', exact: true})
        .getByRole('checkbox');
      for (const tick of await allOf(ticks)) await tick.click();
      await page.mouse.wheel(0, 2000);
      await expect(walk.slimBar).toHaveCSS('opacity', '1');
      const reason = walk.slimBar.getByText('Tick a transaction first');
      expect(
        await reason.evaluate(({scrollWidth, clientWidth}) => scrollWidth <= clientWidth),
      ).toBe(true);
    });
  });

for (const viewport of [
  {width: 320, height: 256},
  {width: 568, height: 290},
])
  test(`in a window ${viewport.width} by ${viewport.height} px, a step scrolls whole from its name to its last category, the next one starts at its top, and Previous leads back to where it was scrolled`, async ({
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
    await scrolledToEnd(walk.header);
    const left = await boxOf(walk.header);
    await walk.skip.click();
    await expect(walk.merchant('City Transit')).toBeInViewport({ratio: 0.9});
    await pressUntil(walk.previous, walk.merchant('Example Market'));
    await animationsSettled(walk.root);
    expect(layoutShifts(left, await boxOf(walk.header))).toEqual([]);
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
