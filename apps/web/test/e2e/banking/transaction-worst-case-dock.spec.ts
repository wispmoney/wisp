import type {Page} from '@playwright/test';

import {TODAY} from '../../data/test-bank-data.data';
import {CAFE, WORST_DAYS, worstCaseWithHistory} from '../../data/transaction-worst-case.data';
import {
  expect,
  rowParts,
  selectionDock,
  test,
  transactionList,
  transactionRow,
} from '../../fixtures';
import {
  SEARCH_LINE,
  animationsSettled,
  boxOf,
  brokenAmounts,
  contentCard,
  expectNoHorizontalOverflow,
  expectTheme,
  searchLine,
  storeTheme,
} from '../../utils/layout';
import {seedWorstCase} from '../../utils/worst-case';

test.use({timezoneId: 'Europe/Amsterdam'});

const SELECTED = '4 selected · €86,419,753.20';
const HOUSING = 'Housing and utilities';

async function openWorstDays(
  page: Page,
  bankData: Parameters<typeof seedWorstCase>[1],
  width: number,
  theme: 'light' | 'dark',
) {
  await storeTheme(page, theme);
  await seedWorstCase(page, bankData, worstCaseWithHistory());
  await page.clock.setFixedTime(TODAY);
  await page.setViewportSize({width, height: 900});
  await page.goto(WORST_DAYS);
  await expectTheme(page, theme);
  await expect(transactionRow(page, CAFE).root).toBeVisible();
  await expect(transactionList(page).rows).toHaveCount(4);
}

async function expectDockFits(page: Page, theme: string, width: number) {
  const dock = selectionDock(page);
  await expect(dock.summary).toHaveText(SELECTED);
  await animationsSettled(dock.root);
  const [barBox, mainBox] = await Promise.all([boxOf(dock.root), boxOf(page.getByRole('main'))]);
  expect(barBox.x, `dock at ${width}px`).toBeGreaterThanOrEqual(mainBox.x);
  expect(barBox.x + barBox.width).toBeLessThanOrEqual(mainBox.x + mainBox.width + 1);
  const [barColor, pageColor] = await Promise.all([
    dock.root.evaluate((element) => getComputedStyle(element).backgroundColor),
    contentCard(page).evaluate((element) => getComputedStyle(element).backgroundColor),
  ]);
  expect(barColor, `dock colour in ${theme}`).toBe(pageColor);
  const fits = await dock.root.evaluate((element) => {
    const box = element.getBoundingClientRect();
    return [...element.querySelectorAll('button')]
      .map((button) => button.getBoundingClientRect())
      .every((button) => button.left >= box.left && button.right <= box.right);
  });
  expect(fits, `dock controls at ${width}px`).toBe(true);
  return barBox;
}

async function expectChangeStep(page: Page, width: number) {
  const step = page.getByRole('region', {name: `Change 4 to ${HOUSING}?`});
  await expect(step.getByRole('heading')).toHaveText(`Change 4 to ${HOUSING}?`);
  await animationsSettled(step);
  const stepBox = await boxOf(step);
  for (const button of await step.getByRole('button').all()) {
    const box = await boxOf(button);
    expect(box.x + box.width, `step button at ${width}px`).toBeLessThanOrEqual(
      stepBox.x + stepBox.width + 1,
    );
  }
  await expect(step.getByRole('button', {name: 'Change all 14'})).toBeVisible();
  expect(await brokenAmounts(step), `step amounts at ${width}px`).toEqual([]);
  await expectNoHorizontalOverflow(page);
  return step;
}

for (const theme of ['light', 'dark'] as const) {
  test(`at 1440px in ${theme}, the dock fits a worst-case selection and changes its category from a pop-up above it`, async ({
    page,
    bankData,
  }) => {
    test.slow();
    const width = 1440;
    await openWorstDays(page, bankData, width, theme);
    const dock = selectionDock(page);
    const firstRow = transactionList(page).rows.first();
    await firstRow.hover();
    await rowParts(firstRow).select.click();
    await dock.root.getByRole('button', {name: 'Select all 4'}).click();
    await expectDockFits(page, theme, width);
    await expectNoHorizontalOverflow(page);

    await dock.category.click();
    const search = page.getByPlaceholder('Search categories…');
    const options = page.getByRole('listbox');
    const list = options.locator('xpath=ancestor::*[@data-radix-scroll-area-viewport][1]');
    await animationsSettled(page.locator('[data-radix-popper-content-wrapper]'));
    const [searchBefore, listBox] = await Promise.all([boxOf(search), boxOf(list)]);
    expect(await searchLine(search)).toEqual(SEARCH_LINE);
    expect(listBox.height).toBeLessThanOrEqual(288);
    await list.hover();
    await page.mouse.wheel(0, 2000);
    await expect.poll(() => list.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
    expect((await boxOf(search)).y).toBe(searchBefore.y);
    await search.fill('hous');
    await expect(page.getByRole('option')).toHaveText([HOUSING]);
    await page.getByRole('option', {name: HOUSING}).click();

    const step = await expectChangeStep(page, width);
    const popup = page.getByRole('dialog', {name: 'Change category'});
    await expect(popup).toContainText(`Change 4 to ${HOUSING}?`);
    const [popupBox, category] = await Promise.all([boxOf(popup), boxOf(dock.category)]);
    expect(popupBox.y, 'pop-up inside the window').toBeGreaterThanOrEqual(0);
    expect(popupBox.y + popupBox.height, 'pop-up over Category').toBeLessThanOrEqual(category.y);
    await step.getByRole('button', {name: 'Cancel'}).click();
    await expect(step).toBeHidden();
    await dock.clear.click();
    await expect(dock.root).toBeHidden();
  });

  for (const width of [390, 320]) {
    test(`at ${width}px in ${theme}, the dock spans a phone with a worst-case selection and changes its category from a sheet`, async ({
      page,
      bankData,
    }) => {
      test.slow();
      await openWorstDays(page, bankData, width, theme);
      const dock = selectionDock(page);
      const firstRow = rowParts(transactionList(page).rows.first());
      await page.getByRole('button', {name: 'More', exact: true}).click();
      await page.getByRole('menuitem', {name: 'Select'}).click();
      await expect(dock.summary).toHaveText('Select transactions');
      const [box, tile] = await Promise.all([boxOf(firstRow.select), boxOf(firstRow.tile)]);
      expect(Math.round(tile.x), `tile at ${width}px`).toBe(16);
      expect(
        Math.abs(box.x + box.width / 2 - tile.x - tile.width / 2),
        `box on its tile at ${width}px`,
      ).toBeLessThan(1);
      await page.getByRole('button', {name: 'Select all', exact: true}).click();
      const barBox = await expectDockFits(page, theme, width);
      expect(Math.round(barBox.width), `dock spans the screen at ${width}px`).toBe(width);
      const [done, count] = await Promise.all([boxOf(dock.done), boxOf(dock.summary)]);
      expect(done.x + done.width, `Done at ${width}px`).toBeLessThanOrEqual(width);
      expect(count.height, `count on one line at ${width}px`).toBeLessThan(28);
      await expectNoHorizontalOverflow(page);

      await dock.category.click();
      const sheet = page.getByRole('dialog', {name: /^Category for /});
      const search = sheet.getByRole('searchbox', {name: 'Search categories'});
      await expect(search).not.toBeFocused();
      expect(await searchLine(search)).toEqual({...SEARCH_LINE, outline: expect.any(String)});
      await search.fill('hous');
      await expect(sheet.getByRole('listitem')).toHaveText([HOUSING]);
      await search.fill('no such category');
      await expect(sheet.getByRole('status')).toHaveText('No categories found.');
      await search.fill('hous');
      await sheet.getByRole('button', {name: HOUSING}).click();

      const step = await expectChangeStep(page, width);
      await step.getByRole('button', {name: 'Cancel'}).click();
      await expect(step).toBeHidden();
      await dock.done.click();
      await expect(dock.root).toBeHidden();
    });
  }
}

test('on a phone, the category sheet for selected rows opens with an empty search after Escape closes it', async ({
  page,
  bankData,
}) => {
  await openWorstDays(page, bankData, 390, 'light');
  const dock = selectionDock(page);
  await page.getByRole('button', {name: 'More', exact: true}).click();
  await page.getByRole('menuitem', {name: 'Select'}).click();
  await page.getByRole('button', {name: 'Select all', exact: true}).click();
  await expect(dock.summary).toHaveText(SELECTED);
  const sheet = page.getByRole('dialog', {name: /^Category for /});
  const search = sheet.getByRole('searchbox', {name: 'Search categories'});
  await dock.category.click();
  await expect(search).toHaveValue('');
  await search.fill('hous');
  await sheet.getByRole('button', {name: HOUSING}).focus();
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
  await dock.category.click();
  await expect(search).toHaveValue('');
  await page.keyboard.press('Escape');
  await expect(sheet).toBeHidden();
});
