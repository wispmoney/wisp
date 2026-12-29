import type {Page} from '@playwright/test';

import {
  bulkEditing,
  expect,
  messages,
  notice,
  rowParts,
  test,
  transactionList,
} from '../../fixtures';
import {expectAccessible} from '../../utils/accessibility';
import {loseReplies} from '../../utils/api-mocks';
import {
  animationsSettled,
  atDoubleText,
  atLargeText,
  atUsualText,
  boxOf,
  brokenAmounts,
  expectNoHorizontalOverflow,
  outOfReach,
  outside,
  smallTargets,
} from '../../utils/layout';
import {countAfterToasts} from '../../utils/toasts';
import {openWorstDays} from '../../utils/worst-case';

// Playwright: page.route misses requests a service worker answers.
test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const ROWS = 4;
const HOUSING = 'Housing and utilities';

async function expectBarFits(page: Page, width: number) {
  const {bar} = bulkEditing(page);
  await animationsSettled(bar);
  const box = await boxOf(bar);
  expect(box.x, `bar at ${width}px`).toBeGreaterThanOrEqual(12);
  expect(box.x + box.width, `bar at ${width}px`).toBeLessThanOrEqual(width - 12);
  expect(await outside(bar, 'button'), `bar controls at ${width}px`).toEqual([]);
  await expectNoHorizontalOverflow(page);
  return box;
}

async function expectSheetFits(page: Page, width: number) {
  const {sheet} = bulkEditing(page);
  await animationsSettled(sheet);
  const box = await boxOf(sheet);
  expect(box.x, `sheet at ${width}px`).toBeGreaterThanOrEqual(0);
  expect(box.y, `sheet at ${width}px`).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width, `sheet at ${width}px`).toBeLessThanOrEqual(width);
  expect(await outside(sheet, 'button'), `sheet controls at ${width}px`).toEqual([]);
  expect(await brokenAmounts(sheet), `sheet amounts at ${width}px`).toEqual([]);
  return box;
}

async function throughEverySheet(page: Page, width: number, check: () => Promise<void>) {
  const bulk = bulkEditing(page);
  const close = async () => {
    await bulk.sheet.getByRole('button', {name: 'Close'}).click();
    await expect(bulk.sheet).toHaveCount(0);
  };
  await bulk.chooseCategory(HOUSING);
  await expect(bulk.similar).toBeVisible();
  await bulk.similar.click();
  await expect(bulk.save).toHaveAccessibleName('Update 14 transactions');
  await expectSheetFits(page, width);
  await check();
  await close();
  await bulk.tag.click();
  await expect(bulk.save).toBeVisible();
  await expectSheetFits(page, width);
  await check();
  await close();
  await bulk.totals.click();
  await expect(bulk.sheet).toContainText('and 1 more');
  await expectSheetFits(page, width);
  await check();
  await close();
}

for (const {width, hasTouch} of [
  {width: 320, hasTouch: true},
  {width: 390, hasTouch: true},
  {width: 1000, hasTouch: false},
  {width: 1440, hasTouch: false},
])
  test.describe(`at ${width}px`, () => {
    test.use({hasTouch});

    for (const theme of ['light', 'dark'] as const)
      test(`the bar, its sheets and the toast fit worst-case rows in ${theme}, also at 150% text, and a sheet’s title at 200%`, async ({
        page,
        bankData,
      }) => {
        test.slow();
        await openWorstDays(page, bankData, width, theme);
        const {rows} = transactionList(page);
        await expect(rows).toHaveCount(ROWS);
        const bulk = bulkEditing(page);
        const cutTitle = () =>
          bulk.sheet
            .getByRole('heading', {name: 'Review changes'})
            .evaluate((heading) => heading.scrollWidth - heading.clientWidth);
        await bulk.start();
        for (let index = 0; index < ROWS; index++) await rowParts(rows.nth(index)).open.click();
        await expect(bulk.count).toHaveText(`${ROWS} selected`);
        await page.setViewportSize({width, height: 280});
        const [low, list] = await Promise.all([boxOf(bulk.bar), boxOf(rows.first())]);
        expect(low.x, 'in a low window the bar stays in the list').toBeGreaterThanOrEqual(list.x);
        expect(low.x + low.width).toBeLessThanOrEqual(list.x + list.width);
        await page.setViewportSize({width, height: 900});
        const bar = await expectBarFits(page, width);
        expect(bar.height).toBe(width < 1000 ? 107 : 60);
        expect(await smallTargets(bulk.bar)).toEqual([]);
        await expectAccessible(page);
        await throughEverySheet(page, width, () => expectAccessible(page));

        await atLargeText(page, async () => {
          await expectBarFits(page, width);
          await throughEverySheet(page, width, async () => {});
          await loseReplies(page, '**/bank-transactions/bulk-left-out-of-totals', {times: 2});
          await bulk.totals.click();
          await bulk.save.click();
          await expect(bulk.save).toHaveAccessibleName("Couldn't confirm · Check again");
          expect(await countAfterToasts(page, messages(page))).toBe(1);
          await expectSheetFits(page, width);
          await page.keyboard.press('Escape');
          await expect(bulk.sheet).toHaveCount(0);
          await expectBarFits(page, width);
          await bulk.checkAgain.click();
          const toast = notice(page).root;
          await expect(toast).toContainText('transactions left out of totals');
          await animationsSettled(toast);
          const box = await boxOf(toast);
          expect(box.x).toBeGreaterThanOrEqual(12);
          expect(box.x + box.width).toBeLessThanOrEqual(width - 12);
          await expectNoHorizontalOverflow(page);
          await bulk.start();
          await expectBarFits(page, width);
          const [lifted, under] = await Promise.all([boxOf(toast), boxOf(bulk.bar)]);
          expect(lifted.y + lifted.height, 'the toast is clear of the bar').toBeLessThan(under.y);
          await rowParts(rows.first()).open.click();
          await bulk.chooseCategory(HOUSING);
          expect(await cutTitle(), 'the whole title shows').toBeLessThanOrEqual(0);
        });
        await atDoubleText(page, async () => {
          expect(await cutTitle(), 'the whole title shows at 200% text').toBeLessThanOrEqual(0);
        });
      });
  });

for (const [name, at] of [
  ['the usual text', atUsualText],
  ['150% text', atLargeText],
] as const)
  test(`in a window 240px high with ${name}, Review changes scrolls whole, with every row and button in reach`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    await openWorstDays(page, bankData, 1280, 'light');
    const {rows} = transactionList(page);
    await expect(rows).toHaveCount(ROWS);
    const bulk = bulkEditing(page);
    await bulk.start();
    for (let index = 0; index < ROWS; index++) await rowParts(rows.nth(index)).open.click();
    await page.setViewportSize({width: 1280, height: 240});
    await at(page, async () => {
      await bulk.category.click();
      await animationsSettled(bulk.sheet);
      const near = await boxOf(bulk.sheet);
      await bulk.option(HOUSING).click();
      await expect(bulk.similar).toBeVisible();
      await animationsSettled(bulk.sheet);
      const review = await boxOf(bulk.sheet);
      expect(review.y + review.height).toBeCloseTo(near.y + near.height, 0);
      const scrolling = await bulk.sheet.evaluate((sheet) =>
        [...sheet.querySelectorAll('*')]
          .filter(
            (part) =>
              /auto|scroll/.test(getComputedStyle(part).overflowY) &&
              part.scrollHeight > part.clientHeight,
          )
          .map((part) => [...part.children].map(({tagName}) => tagName)),
      );
      expect(scrolling, 'one box scrolls, with the heading, the rows and the buttons').toEqual([
        ['HEADER', 'DIV', 'FOOTER'],
      ]);
      const controls = bulk.sheet.locator('button:enabled, [role="switch"]');
      expect(await outOfReach(controls)).toEqual([]);
    });
  });

test('on a tablet, Category opened above the bar stands on the touch keyboard while it covers the bar, with the field and the first match in view, and returns to the bar after it', async ({
  page,
  bankData,
}) => {
  test.slow();
  await openWorstDays(page, bankData, 1180, 'light');
  await page.setViewportSize({width: 1180, height: 760});
  const bulk = bulkEditing(page);
  await bulk.start();
  await rowParts(transactionList(page).rows.first()).open.click();
  await bulk.category.click();
  await animationsSettled(bulk.sheet);
  const bottomOf = async () => {
    const {y, height} = await boxOf(bulk.sheet);
    return Math.round(y + height);
  };
  const atBar = await bottomOf();
  const field = bulk.sheet.getByRole('combobox');
  await field.click();
  const see = (offsetTop: number, height: number) =>
    page.evaluate(
      (view) => {
        for (const [name, value] of Object.entries(view))
          Object.defineProperty(VisualViewport.prototype, name, {
            configurable: true,
            get: () => value,
          });
        window.visualViewport!.dispatchEvent(new Event('resize'));
      },
      {offsetTop, height},
    );
  await field.pressSequentially('Hous');
  const match = bulk.option(HOUSING);
  for (const top of [0, 130]) {
    await see(top, 345);
    await expect.poll(bottomOf, `with the view at ${top}`).toBe(top + 345 - 14);
    for (const part of [field, match]) {
      const {y, height} = await boxOf(part);
      expect(y).toBeGreaterThanOrEqual(top);
      expect(y + height).toBeLessThanOrEqual(top + 345);
    }
    expect(await outOfReach(match)).toEqual([]);
    await field.focus();
  }
  await see(0, 760);
  await expect.poll(bottomOf).toBe(atBar);
  await match.click();
  await expect(bulk.save).toBeVisible();
});
