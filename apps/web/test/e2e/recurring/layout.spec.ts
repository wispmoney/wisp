import type {Page} from '@playwright/test';

import {demoRecurring, mockRecurringPage, worstCaseRecurring} from '../../data/recurring.data';
import {expect, test} from '../../fixtures';
import {
  animationsSettled,
  atLargeText,
  boxOf,
  brokenAmounts,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  pageScroller,
  storeTheme,
} from '../../utils/layout';

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

const layouts = [
  {width: 1440, theme: 'light'},
  {width: 1440, theme: 'dark'},
  {width: 390, theme: 'light'},
  {width: 390, theme: 'dark'},
  {width: 320, theme: 'dark'},
] as const;

const offRows = (page: Page) =>
  page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        'main [data-testid^="recurring-series-"] > button, main [data-testid^="recurring-calendar-item-"] > button, [aria-label="Recurring payment details"] [data-transaction-id] > a',
      ),
    )
      .filter((row) => row.offsetParent !== null)
      .filter((row) => {
        const tile = row.querySelector<HTMLElement>('[data-testid="merchant-logo-tile"]');
        const box = tile?.getBoundingClientRect();
        return row.offsetHeight !== 60 || box?.width !== 36 || box.height !== 36;
      })
      .map((row) => row.getAttribute('aria-label') ?? row.textContent),
  );

/** Status cells whose text is cut off or spills out of the cell. */
const cutStatus = (page: Page) =>
  page
    .getByRole('list', {name: 'Payment status'})
    .getByRole('listitem')
    .evaluateAll((cells) =>
      cells
        .filter((cell) =>
          [cell, ...cell.querySelectorAll<HTMLElement>('*')].some(
            (element) => element.scrollWidth > element.clientWidth + 1,
          ),
        )
        .map((cell) => cell.textContent),
    );

const brokenDays = (page: Page) =>
  page.evaluate(() => {
    const days = Array.from(
      document.querySelectorAll<HTMLElement>('[data-testid^="recurring-day-"]'),
    );
    const widths = new Set(days.map((day) => Math.round(day.getBoundingClientRect().width)));
    const spilled = days
      .filter((day) => {
        const box = day.getBoundingClientRect();
        return Array.from(day.querySelectorAll('button')).some((chip) => {
          const rect = chip.getBoundingClientRect();
          return rect.left < box.left - 0.5 || rect.right > box.right + 0.5;
        });
      })
      .map((day) => day.dataset.testid);
    return {widths: widths.size, spilled};
  });

for (const [name, lists] of [
  ['demo', demoRecurring],
  ['worst-case', worstCaseRecurring],
] as const) {
  for (const {width, theme} of layouts) {
    test(`Recurring fits ${name} data at ${width}px in ${theme}`, async ({page}) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setViewportSize({width, height: 1000});
      await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
      await storeTheme(page, theme);
      const data = lists();
      await mockRecurringPage(page, data);
      await page.goto('/recurring');
      await expectTheme(page, theme);
      await expect(page.getByTestId('recurring-summary')).toBeVisible();
      await expectLoaded(page);
      await page.evaluate(() => document.fonts.ready);

      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      expect.soft(await offRows(page)).toEqual([]);

      await page.getByRole('radio', {name: 'Calendar'}).click();
      await expect(page.getByTestId('recurring-day-2026-10-01')).toBeVisible();
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      expect.soft(await brokenDays(page)).toEqual({widths: 1, spilled: []});
      const firstDay = page.getByTestId('recurring-day-2026-10-01');
      if (width < 768) {
        const dayButton = firstDay.getByRole('button');
        expect.soft((await boxOf(dayButton)).height).toBeGreaterThanOrEqual(44);
        await dayButton.click();
        await expect(page.getByRole('region', {name: 'Payments on 1 October'})).toBeVisible();
        expect.soft(await offRows(page)).toEqual([]);
        await expectNoHorizontalOverflow(page);
        expect.soft(await brokenAmounts(page)).toEqual([]);
      }
      await atLargeText(page, () => expectNoHorizontalOverflow(page));

      await page.getByRole('radio', {name: 'List'}).click();
      for (const fold of await page.locator('main details > summary').all()) await fold.click();
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      expect.soft(await offRows(page)).toEqual([]);
      await atLargeText(page, () => expectNoHorizontalOverflow(page));

      // A series opened far down the list leaves the list where it was.
      const lastRow = page.locator('main [data-testid^="recurring-series-"]').last();
      const lastKey = (await lastRow.getAttribute('data-testid'))!.replace('recurring-series-', '');
      const opened = [...data.expenses.series, ...data.income.series].find(
        ({key}) => key === lastKey,
      )!;
      await page.setViewportSize({width, height: 500});
      const scroller = pageScroller(page);
      await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
      await lastRow.getByRole('button').click();
      const detail = page.getByRole('region', {name: 'Recurring payment details'});
      await expect(detail).toContainText(opened.name);
      await expect(lastRow).toBeInViewport();
      await expectLoaded(detail);
      await animationsSettled(detail);
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      const [frameBox, closeBox] = await Promise.all([
        boxOf(detail.locator('..')),
        boxOf(detail.getByRole('button', {name: 'Close details'})),
      ]);
      expect.soft(closeBox.x + closeBox.width).toBeLessThanOrEqual(frameBox.x + frameBox.width);
      await atLargeText(page, () => expectNoHorizontalOverflow(page));

      // A counted series, with its status row and payments, also fits at the largest text.
      const counted = [...data.expenses.series, ...data.income.series].find(
        ({thisMonth}) => thisMonth !== null,
      )!;
      await page.setViewportSize({width, height: 1000});
      if (width < 1024) await page.keyboard.press('Escape');
      await page.getByTestId(`recurring-series-${counted.key}`).first().getByRole('button').click();
      await expect(detail).toContainText(counted.name);
      await expectLoaded(detail);
      await expect(detail.getByRole('list', {name: 'Payment status'})).toBeVisible();
      await animationsSettled(detail);
      expect.soft(await offRows(page)).toEqual([]);
      expect.soft(await cutStatus(page)).toEqual([]);
      await atLargeText(page, async () => {
        await expectNoHorizontalOverflow(page);
        expect.soft(await cutStatus(page)).toEqual([]);
      });

      expect(errors).toEqual([]);
    });
  }
}
