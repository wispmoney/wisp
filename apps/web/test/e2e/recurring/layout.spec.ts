import type {Page} from '@playwright/test';

import {
  demoRecurring,
  emptyMonthRecurring,
  mockRecurringPage,
  worstCaseRecurring,
} from '../../data/recurring.data';
import {expect, test} from '../../fixtures';
import {fulfillJson} from '../../utils/api-mocks';
import {
  animationsSettled,
  atLargeDefaultFont,
  atLargeText,
  boxOf,
  brokenAmounts,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  layoutShifts,
  pageScroller,
  storeTheme,
  wheelIntoView,
  wheelPage,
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

/** Parts of the bar that leave it or are too narrow to see. */
const brokenBar = (page: Page) =>
  page.getByTestId('recurring-bar-segment').evaluateAll((parts) =>
    parts
      .filter((part) => {
        const rect = part.getBoundingClientRect();
        const box = part.parentElement!.getBoundingClientRect();
        return rect.width < 6 || rect.left < box.left - 0.5 || rect.right > box.right + 0.5;
      })
      .map((part) => part.dataset.segment),
  );

/** Hovers the bar's first part: the title line names it, and nothing moves or spills. */
async function readBar(page: Page) {
  const chart = page.getByTestId('recurring-chart');
  const part = chart.getByTestId('recurring-bar-segment').first();
  if (!(await part.count())) return;
  // eslint-disable-next-line no-restricted-syntax -- only places the page for measuring; its scrolling is not under test
  await chart.scrollIntoViewIfNeeded();
  const before = await boxOf(page.getByTestId('recurring-figure'));
  await part.hover();
  await expect(chart.getByTestId('chart-readout')).not.toHaveText('');
  const readout = chart.getByTestId('chart-readout');
  if (await readout.locator('svg').count())
    expect
      .soft(
        await readout.evaluate((line) =>
          [line, ...line.children].some((part) => part.scrollWidth > part.clientWidth),
        ),
      )
      .toBe(false);
  expect.soft(layoutShifts(before, await boxOf(page.getByTestId('recurring-figure')))).toEqual([]);
  await expectNoHorizontalOverflow(page);
  const shown = (await page.getByTestId('recurring-figure').textContent()) ?? '';
  expect
    .soft((await brokenAmounts(page)).filter((amount) => shown.includes(amount ?? '')))
    .toEqual([]);
  await page.getByRole('heading', {name: 'Recurring', level: 1}).hover();
}

for (const [name, lists] of [
  ['demo', demoRecurring],
  ['worst-case', worstCaseRecurring],
  ['empty-month', emptyMonthRecurring],
] as const) {
  for (const {width, theme} of layouts) {
    test(`Recurring fits ${name} data at ${width}px in ${theme}`, async ({page, browserName}) => {
      // The worst case also opens a long series and loads its later payments, past 10 s in WebKit.
      test.slow(name === 'worst-case');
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

      expect.soft(await brokenBar(page)).toEqual([]);
      const paidFold = page.getByRole('button', {name: /^Paid in /});
      if (await paidFold.count()) await paidFold.click();
      const pastFold = page.getByRole('button', {name: /^Show \d/});
      if (await pastFold.count()) {
        const [fold, list, chevron] = await Promise.all([
          boxOf(pastFold),
          boxOf(pastFold.locator('..')),
          boxOf(pastFold.locator('svg')),
        ]);
        expect(fold.width, 'the fold spans the list').toBe(list.width);
        expect(chevron.x - list.x, 'its words start at the left').toBeLessThan(24);
        await pastFold.click();
      }
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      expect.soft(await offRows(page)).toEqual([]);
      await atLargeText(page, async () => {
        await expectNoHorizontalOverflow(page);
        expect.soft(await brokenBar(page)).toEqual([]);
        await readBar(page);
      });

      // Switching views moves neither the summary nor the list under it.
      await atLargeText(page, async () => {
        const summary = page.getByTestId('recurring-figure');
        await animationsSettled(summary);
        const before = await boxOf(summary);
        await page.getByRole('radio', {name: 'All', exact: true}).click();
        await expect(summary).toContainText('Monthly bills cost about');
        await animationsSettled(summary);
        expect.soft(layoutShifts(before, await boxOf(summary))).toEqual([]);
      });
      const allFold = page.getByRole('button', {name: /^Show \d/});
      if (await allFold.count()) await allFold.click();
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      expect.soft(await offRows(page)).toEqual([]);
      await atLargeText(page, async () => {
        await expectNoHorizontalOverflow(page);
        expect.soft(await brokenBar(page)).toEqual([]);
        await readBar(page);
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
      // Closing leaves a list that fits the window at the top, with nothing to hold.
      // On a phone the drawer covers the list, so only the list beside details can be scrolled first. The row holds to
      // within a pixel (src/utils/page-scroller.ts), hence half a pixel here rather than layoutShifts.
      if (name !== 'empty-month') {
        if (width >= 1024) await wheelPage(lastRow, -50);
        const closeTop = (await boxOf(lastRow)).y;
        if (width >= 1024) await detail.getByRole('button', {name: 'Close details'}).click();
        else await page.keyboard.press('Escape');
        await expect(detail).toBeHidden();
        await animationsSettled(lastRow);
        expect((await boxOf(lastRow)).y).toBeCloseTo(closeTop, 0);
      }

      const counted = [...data.expenses.series, ...data.income.series].find(
        ({thisMonth}) => thisMonth !== null,
      )!;
      await page.setViewportSize({width, height: 1000});
      if (width < 1024 && name === 'empty-month') await page.keyboard.press('Escape');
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
        expect.soft(layoutShifts(before.height, (await boxOf(headline)).height)).toEqual([]);
        await expectNoHorizontalOverflow(page);
        expect.soft(await brokenAmounts(page)).toEqual([]);
        await detail.getByRole('heading', {level: 2}).hover();
        await expect(headline).toHaveText(/about/);
      }
      await withDetailsAtLargeText(() => expectNoHorizontalOverflow(page));

      const long = [...data.expenses.series, ...data.income.series].find(
        (one) => one.transactionCount > 10 && !one.hidden && one.status === 'ACTIVE',
      );
      if (long) {
        if (width < 1024) await page.keyboard.press('Escape');
        await page.getByTestId(`recurring-series-${long.key}`).first().getByRole('button').click();
        await expect(detail).toContainText(long.name);
        const loadMore = detail.getByRole('button', {name: 'Load more'});
        await wheelIntoView(page, loadMore);
        await withDetailsAtLargeText(() => expectNoHorizontalOverflow(page));
        await loadMore.click();
        await expect(loadMore).toBeHidden();
        await expectLoaded(detail);
        await expectNoHorizontalOverflow(page);
        expect.soft(await offRows(page)).toEqual([]);
        await withDetailsAtLargeText(() => expectNoHorizontalOverflow(page));
      }

      expect(errors).toEqual([]);
    });
  }
}

test.describe('on a touch screen', () => {
  test.use({hasTouch: true});

  test('a picked category whose name and amount fill a phone title line drops its icon, shows it again once the line widens or the note shortens, and drops it when the line narrows or its text grows', async ({
    page,
  }) => {
    await page.setViewportSize({width: 320, height: 900});
    await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
    await mockRecurringPage(page, worstCaseRecurring());
    await page.goto('/recurring');
    await page.getByRole('radio', {name: 'All', exact: true}).click();
    const chart = page.getByTestId('recurring-chart');
    const readout = chart.getByTestId('chart-readout');
    const parts = chart.getByTestId('recurring-bar-segment');
    const widths = await parts.evaluateAll((all) =>
      all.map((one) => (one as HTMLElement).offsetWidth),
    );
    await atLargeText(page, async () => {
      await parts.nth(widths.indexOf(Math.max(...widths))).tap();
      await expect(readout).toContainText('€107,576.64 a month');
      await expect(readout.locator('svg')).toHaveCount(0);
      await page.setViewportSize({width: 844, height: 390});
      await expect(readout).toContainText('€107,576.64 a month');
      await expect(readout.locator('svg')).toHaveCount(1);
      await page.setViewportSize({width: 320, height: 900});
      await expect(readout).toContainText('€107,576.64 a month');
      await expect(readout.locator('svg')).toHaveCount(0);
      await page.setViewportSize({width: 440, height: 900});
      await expect(readout.locator('svg')).toHaveCount(0);
      const cheaper = worstCaseRecurring();
      cheaper.expenses.series = cheaper.expenses.series.map((one) =>
        one.category === 'ENTERTAINMENT' ? {...one, monthlyEquivalent: '1.00'} : one,
      );
      await page.route('**/recurring-series?**', (route) => fulfillJson(route, cheaper));
      await page.context().setOffline(true);
      await page.context().setOffline(false);
      await expect(readout).not.toContainText('€107,576.64');
      await expect(readout.locator('svg')).toHaveCount(1);
      // Only the title line's text grows, with its line height as larger text sets it, so the line keeps its width.
      await page.addStyleTag({
        content: '[data-testid="chart-readout"] { font-size: 2.5em; line-height: 1.5; }',
      });
      await expect(readout).toContainText('Entertainment');
      await expect(readout.locator('svg')).toHaveCount(0);
    });
  });
});
for (const {width, text} of [
  {width: 1440, text: 1},
  {width: 390, text: 1},
  {width: 320, text: 1.5},
]) {
  test(`while Recurring loads at ${width}px${text > 1 ? ' with large text' : ''}, its placeholders sit where the summary, first heading and first row land, and run past the screen like the list`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
    await mockRecurringPage(page, demoRecurring());
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/recurring-series?**', async (route) => {
      await answered;
      await route.fallback();
    });

    const parts = () =>
      page.locator('main').evaluate((main) => {
        // Measured from under the header: its late count, which can wrap it, is known only once the list loads.
        const top = main
          .querySelector('[data-testid="page-title-row"]')!
          .getBoundingClientRect().bottom;
        const box = (element: Element | null | undefined) => {
          if (!element) return null;
          const {x, y, width, height} = element.getBoundingClientRect();
          return {x, y: y - top, width, height};
        };
        const loading = main.querySelector('[role="status"]');
        const scope = loading ?? main;
        return {
          toggle: main.querySelector('[role="radiogroup"]')?.getBoundingClientRect().width,
          summary: box(
            scope.querySelector(
              loading ? '[data-placeholder="summary"]' : '[data-testid="recurring-figure"]',
            ),
          ),
          heading: box(
            loading
              ? scope.querySelector('[data-placeholder="heading"]')
              : scope.querySelector('section[aria-label] > div'),
          ),
          // The row inside its item: an item's divider shows only when another row follows it.
          row: box(
            scope.querySelector(
              loading ? '[data-placeholder="row"] > *' : 'li[data-testid^="recurring-series-"] > *',
            ),
          ),
        };
      });
    let before;
    try {
      await page.goto('/recurring');
      if (text > 1) await page.addStyleTag({content: `html { font-size: ${text * 100}%; }`});
      await expect(page.getByRole('status', {name: 'Loading recurring payments'})).toBeVisible();
      await expect(page.getByRole('radio', {name: 'All'})).toBeDisabled();
      await page.evaluate(() => document.fonts.ready);
      await expectNoHorizontalOverflow(page);
      const lastRow = await page
        .locator('[data-placeholder="row"]')
        .last()
        .evaluate((row) => row.getBoundingClientRect().bottom - innerHeight);
      expect(lastRow).toBeGreaterThan(0);
      before = await parts();
    } finally {
      answer();
    }
    await expect(page.getByTestId('recurring-figure')).toBeVisible();
    await expectLoaded(page);
    expect(layoutShifts(before, await parts())).toEqual([]);
  });
}

for (const width of [1440, 390]) {
  test(`while a recurring payment's payments load at ${width}px, its chart and rows land where their placeholders were`, async ({
    page,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.clock.setFixedTime(new Date('2026-10-15T10:00:00Z'));
    const lists = worstCaseRecurring();
    const variable = lists.expenses.series.find((series) => series.amountKind === 'VARIABLE')!;
    await mockRecurringPage(page, lists);
    let answer = () => {};
    const answered = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/bank-transactions?**', async (route) => {
      if (new URL(route.request().url()).searchParams.has('filter[recurringSeriesKey]'))
        await answered;
      await route.fallback();
    });
    const details = page.getByRole('region', {name: 'Recurring payment details'});
    const parts = () =>
      details.evaluate((root) => {
        const top = root.getBoundingClientRect().top;
        const box = (selector: string) => {
          const {y, height} = root.querySelector(selector)!.getBoundingClientRect();
          return {y: y - top, height};
        };
        const loading = root.querySelector('[aria-label="Loading payments chart"]');
        return {
          chart: box(
            loading
              ? '[aria-label="Loading payments chart"]'
              : 'section[aria-labelledby="payment-chart-heading"]',
          ),
          facts: box('dl'),
          payments: box('#series-payments-heading'),
          firstRow: box(
            loading ? 'ul[aria-label="Loading payments"] > li' : 'ul[aria-label^="Payments"] > li',
          ).y,
        };
      });
    let before;
    try {
      await page.goto(`/recurring?series=${variable.key}`);
      await expect(details.getByRole('img', {name: 'Loading payments chart'})).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      await animationsSettled(details);
      before = await parts();
    } finally {
      answer();
    }
    await expect(details.getByRole('heading', {name: /^Last \d+ payments$/})).toBeVisible();
    expect(layoutShifts(before, await parts())).toEqual([]);
  });
}
