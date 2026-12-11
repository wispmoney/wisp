import type {Page} from '@playwright/test';

import {
  demoRecurring,
  emptyMonthRecurring,
  mockRecurringPage,
  worstCaseRecurring,
} from '../../data/recurring.data';
import {expect, test} from '../../fixtures';
import {
  animationsSettled,
  atLargeDefaultFont,
  atLargeText,
  boxOf,
  brokenAmounts,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  pageScroller,
  storeTheme,
} from '../../utils/layout';
import {chartBars, expectAxisLabelsInside, inspectBar, panelChart} from '../../utils/panel-chart';

test.use({storageState: {cookies: [], origins: []}, timezoneId: 'Europe/Amsterdam'});

const layouts = [
  {width: 1440, theme: 'light'},
  {width: 1440, theme: 'dark'},
  {width: 1024, theme: 'light'},
  {width: 390, theme: 'light'},
  {width: 390, theme: 'dark'},
  {width: 320, theme: 'dark'},
] as const;

const offRows = (page: Page) =>
  page.evaluate(() =>
    Array.from(
      document.querySelectorAll<HTMLElement>(
        'main [data-testid^="recurring-series-"] > button, [aria-label="Recurring payment details"] [data-transaction-id] > a',
      ),
    )
      .filter((row) => row.offsetParent !== null)
      .filter((row) => {
        const tile = row.querySelector<HTMLElement>('[data-testid="merchant-logo-tile"]');
        const box = tile?.getBoundingClientRect();
        // Two-line rows on narrow lists, one-line rows with columns on wide ones.
        const fits = (height: number, size: number) =>
          row.offsetHeight === height && box?.width === size && box.height === size;
        // A wide row's detail column fits its one line whole.
        const detail = row.querySelector<HTMLElement>('[data-column="detail"]');
        const cut = detail?.offsetParent != null && detail.scrollWidth > detail.clientWidth + 1;
        return cut || (!fits(60, 36) && !fits(44, 24));
      })
      .map((row) => row.getAttribute('aria-label') ?? row.textContent),
  );

/** Properties whose label or amount is cut off or spills out of its row; words after an amount may give way. */
const cutProperties = (page: Page) =>
  page
    .getByRole('region', {name: 'Recurring payment details'})
    .locator('dl > div')
    .evaluateAll((rows) =>
      rows
        .filter((row) =>
          [row, ...row.querySelectorAll<HTMLElement>('dt, dd, .numeric')].some(
            (element) => element.scrollWidth > element.clientWidth + 1,
          ),
        )
        .map((row) => row.textContent),
    );

/** Strip bars or labels that leave the strip, or bars too narrow to see. */
const brokenStrip = (page: Page) =>
  page.evaluate(() => {
    const strip = document.querySelector<HTMLElement>('[data-testid="recurring-day-strip"]');
    if (!strip) return ['no day strip'];
    const box = strip.getBoundingClientRect();
    return Array.from(strip.querySelectorAll<HTMLElement>('button, span'))
      .filter((element) => {
        const rect = element.getBoundingClientRect();
        if (rect.width === 0) return false;
        return rect.left < box.left - 0.5 || rect.right > box.right + 0.5;
      })
      .map((element) => element.dataset.testid ?? element.textContent);
  });

for (const [name, lists] of [
  ['demo', demoRecurring],
  ['worst-case', worstCaseRecurring],
  ['empty-month', emptyMonthRecurring],
] as const) {
  for (const {width, theme} of layouts) {
    test(`Recurring fits ${name} data at ${width}px in ${theme}`, async ({page, browserName}) => {
      const errors: string[] = [];
      page.on('pageerror', (error) => errors.push(error.message));
      await page.setViewportSize({width, height: 1000});
      await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
      await storeTheme(page, theme);
      const data = lists();
      await mockRecurringPage(page, data);
      await page.goto('/recurring');
      await expectTheme(page, theme);
      await expect(page.getByTestId('recurring-figure')).toBeVisible();
      await expectLoaded(page);
      await page.evaluate(() => document.fonts.ready);

      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      expect.soft(await offRows(page)).toEqual([]);

      expect.soft(await brokenStrip(page)).toEqual([]);
      const paidFold = page.getByRole('button', {name: /^Paid in /});
      if (await paidFold.count()) await paidFold.click();
      const pastFold = page.getByRole('button', {name: /^Show \d/});
      if (await pastFold.count()) {
        const [fold, list] = await Promise.all([boxOf(pastFold), boxOf(pastFold.locator('..'))]);
        expect(fold.width, 'the fold is as wide as its words').toBeLessThan(list.width - 32);
        await pastFold.click();
      }
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      expect.soft(await offRows(page)).toEqual([]);
      const chart = page.getByTestId('recurring-chart');
      const readout = chart.getByTestId('chart-readout');
      const brokenChartAmounts = async () => {
        const shown = `${await page.getByTestId('recurring-figure').textContent()}${await chart.textContent()}`;
        return (await brokenAmounts(page)).filter((amount) => shown.includes(amount ?? ''));
      };
      await atLargeText(page, async () => {
        await expectNoHorizontalOverflow(page);
        expect.soft(await brokenStrip(page)).toEqual([]);
        const day = chart.locator('[data-testid="recurring-day-strip"] [data-kind]').first();
        if (await day.count()) {
          await chart.scrollIntoViewIfNeeded();
          const before = await boxOf(chart);
          await day.hover();
          await expect(readout).not.toHaveText('');
          expect.soft(await boxOf(chart)).toEqual(before);
          await expectNoHorizontalOverflow(page);
          expect.soft(await brokenChartAmounts()).toEqual([]);
          await page.getByRole('heading', {name: 'Recurring', level: 1}).hover();
        }
      });

      await atLargeText(page, async () => {
        await animationsSettled(chart);
        const before = await boxOf(chart);
        await page.getByRole('radio', {name: 'All', exact: true}).click();
        await expect(page.getByTestId('recurring-figure')).toContainText('Bills cost about');
        await animationsSettled(chart);
        expect.soft(await boxOf(chart)).toEqual(before);
      });
      const allFold = page.getByRole('button', {name: /^Show \d/});
      if (await allFold.count()) await allFold.click();
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      expect.soft(await offRows(page)).toEqual([]);
      await atLargeText(page, async () => {
        await expectNoHorizontalOverflow(page);
        await chart.scrollIntoViewIfNeeded();
        const before = await boxOf(chart);
        const plot = await boxOf(panelChart(chart));
        await page.mouse.move(plot.x + plot.width / 2, plot.y + plot.height / 2);
        await expect(readout).not.toHaveText('');
        expect.soft(await boxOf(chart)).toEqual(before);
        await expectNoHorizontalOverflow(page);
        expect.soft(await brokenChartAmounts()).toEqual([]);
        await page.getByRole('heading', {name: 'Recurring', level: 1}).hover();
      });
      // At 1024px with details open, larger text closes the rail as the default font setting does; html's font size
      // alone would leave it open beside a list too narrow for any page.
      const withDetailsAtLargeText = async (check: () => Promise<void>) => {
        if (width !== 1024) return atLargeText(page, check);
        if (browserName === 'chromium') return atLargeDefaultFont(page, check);
      };

      // A series opened far down the list leaves the list where it was.
      const lastRow = page.locator('main [data-testid^="recurring-series-"]').last();
      const lastKey = (await lastRow.getAttribute('data-testid'))!.replace('recurring-series-', '');
      const opened = [...data.expenses.series, ...data.income.series].find(
        ({key}) => key === lastKey,
      )!;
      await page.setViewportSize({width, height: 500});
      const scroller = pageScroller(page);
      await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
      // A short list may fit the window; a long one has scrolled.
      if (name !== 'empty-month')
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
      await withDetailsAtLargeText(() => expectNoHorizontalOverflow(page));
      if (width >= 1024) {
        await scroller.evaluate((element) => element.scrollBy(0, -50));
        const closeTop = (await boxOf(lastRow)).y;
        await detail.getByRole('button', {name: 'Close details'}).click();
        await expect(detail).toBeHidden();
        await animationsSettled(lastRow);
        expect((await boxOf(lastRow)).y).toBeCloseTo(closeTop, 0);
      }

      const counted = [...data.expenses.series, ...data.income.series].find(
        ({thisMonth}) => thisMonth !== null,
      )!;
      await page.setViewportSize({width, height: 1000});
      if (width < 1024) await page.keyboard.press('Escape');
      await page.getByTestId(`recurring-series-${counted.key}`).first().getByRole('button').click();
      await expect(detail).toContainText(counted.name);
      await expectLoaded(detail);
      await expect(detail.locator('dl > div').first()).toBeVisible();
      await animationsSettled(detail);
      expect.soft(await offRows(page)).toEqual([]);
      expect.soft(await cutProperties(page)).toEqual([]);
      if (counted.amountKind === 'VARIABLE') {
        await expect(panelChart(detail)).toBeVisible();
        await expectAxisLabelsInside(detail);
        const headline = detail.getByTestId('series-amount');
        const before = await boxOf(headline);
        await inspectBar(page, chartBars(detail).last());
        await expect(headline).not.toHaveText(/about/);
        expect.soft((await boxOf(headline)).height).toBe(before.height);
        await expectNoHorizontalOverflow(page);
        expect.soft(await brokenAmounts(page)).toEqual([]);
        await detail.getByRole('heading', {level: 2}).hover();
        await expect(headline).toHaveText(/about/);
      }
      await withDetailsAtLargeText(() => expectNoHorizontalOverflow(page));

      expect(errors).toEqual([]);
    });
  }
}
