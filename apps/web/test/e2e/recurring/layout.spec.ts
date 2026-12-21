import type {Locator, Page} from '@playwright/test';
import type {
  RecurringSeries,
  RecurringSeriesLists,
  ScopedRecurringSeriesLists,
} from '@wisp/contracts';

import {everydayRecurring, variableBill, yearlyBillOnly} from '../../data/recurring-bank-data.data';
import {mockRecurringPage, worstCaseRecurring} from '../../data/recurring.data';
import {expect, test} from '../../fixtures';
import {fulfillJson, holdRequests, worstCaseReply} from '../../utils/api-mocks';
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
import {barChart, figureOf, readout} from '../../utils/recurring';

test.use({timezoneId: 'Europe/Amsterdam'});

const NOW = new Date('2026-10-15T10:00:00Z');
const MOCKED = {storageState: {cookies: [], origins: []}};

const seriesLists = (page: Page) =>
  page
    .waitForResponse((response) => new URL(response.url()).pathname.endsWith('/recurring-series'))
    .then((response) => response.json() as Promise<RecurringSeriesLists>);

const layouts = [
  {width: 1440, theme: 'light'},
  {width: 1440, theme: 'dark'},
  {width: 1024, theme: 'light'},
  {width: 390, theme: 'light'},
  {width: 390, theme: 'dark'},
  {width: 320, theme: 'dark'},
] as const;

const offRows = (page: Page) =>
  page.getByTestId('merchant-logo-tile').evaluateAll((tiles) =>
    tiles
      .map((tile) => ({
        tile,
        row: tile.closest<HTMLElement>(
          'main [data-series-key] > button, [aria-label="Recurring payment details"] [data-transaction-id] > a',
        ),
      }))
      .filter(({row}) => row !== null && row.offsetParent !== null)
      .filter(({tile, row}) => {
        const box = tile.getBoundingClientRect();
        const fits = (height: number, size: number) =>
          row!.offsetHeight === height && box.width === size && box.height === size;
        const detail = row!.querySelector<HTMLElement>('[data-column="detail"]');
        const cut = detail?.offsetParent != null && detail.scrollWidth > detail.clientWidth + 1;
        return cut || (!fits(60, 36) && !fits(44, 24));
      })
      .map(({row}) => row!.getAttribute('aria-label') ?? row!.textContent),
  );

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

async function readBar(page: Page) {
  const chart = barChart(page);
  const part = chart.getByTestId('recurring-bar-segment').first();
  if (!(await part.count())) return;
  // eslint-disable-next-line no-restricted-syntax -- only places the page for measuring; its scrolling is not under test
  await chart.scrollIntoViewIfNeeded();
  const before = await boxOf(figureOf(page));
  await part.hover();
  const reading = readout(chart);
  await expect(reading).toBeVisible();
  if (await reading.locator('svg').count())
    expect
      .soft(
        await reading.evaluate((line) =>
          [line, ...line.children].some((part) => part.scrollWidth > part.clientWidth),
        ),
      )
      .toBe(false);
  expect.soft(layoutShifts(before, await boxOf(figureOf(page)))).toEqual([]);
  await expectNoHorizontalOverflow(page);
  const shown = (await figureOf(page).textContent()) ?? '';
  expect
    .soft((await brokenAmounts(page)).filter((amount) => shown.includes(amount ?? '')))
    .toEqual([]);
  await page.getByRole('heading', {name: 'Recurring', level: 1}).hover();
}

const seriesRows = (page: Page) => page.locator('main [data-series-key]');
const seriesRow = (page: Page, series: RecurringSeries) =>
  page.locator(`main [data-series-key="${series.key}"]`).first();

async function openFoldsOf(page: Page) {
  const paidFold = page.getByRole('button', {name: /^Paid in /});
  if (await paidFold.count()) await paidFold.click();
  const pastFold = page.getByRole('button', {name: /^Show \d/});
  if (!(await pastFold.count())) return;
  const [fold, list, chevron] = await Promise.all([
    boxOf(pastFold),
    boxOf(pastFold.locator('..')),
    boxOf(pastFold.locator('svg')),
  ]);
  expect(fold.width, 'the fold spans the list').toBe(list.width);
  expect(chevron.x - list.x, 'its words start at the left').toBeLessThan(24);
  await pastFold.click();
}

async function openAllFold(page: Page) {
  const allFold = page.getByRole('button', {name: /^Show \d/});
  if (await allFold.count()) await allFold.click();
}

function detailsAtLargeText(page: Page, width: number, browserName: string) {
  return async (check: () => Promise<void>) => {
    if (width !== 1024) return atLargeText(page, check);
    if (browserName === 'chromium') return atLargeDefaultFont(page, check);
  };
}

async function leaveLastRow(page: Page, lastRow: Locator, width: number, scrolls: boolean) {
  if (scrolls) await closeBesideLastRow(page, lastRow, width);
  await page.setViewportSize({width, height: 1000});
  if (width < 1024 && !scrolls) await page.keyboard.press('Escape');
}

async function closeBesideLastRow(page: Page, lastRow: Locator, width: number) {
  const detail = page.getByRole('region', {name: 'Recurring payment details'});
  if (width >= 1024) await wheelPage(lastRow, -50);
  const closeTop = (await boxOf(lastRow)).y;
  if (width >= 1024) await detail.getByRole('button', {name: 'Close details'}).click();
  else await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  await animationsSettled(lastRow);
  expect((await boxOf(lastRow)).y).toBeCloseTo(closeTop, 0);
}

async function readChartOf(page: Page, detail: Locator, series: RecurringSeries) {
  if (series.amountKind !== 'VARIABLE') return;
  await expect(panelChart(detail)).toBeVisible();
  await expectAxisLabelsInside(detail);
  const headline = detail.locator('header');
  const before = await boxOf(headline);
  await inspectBar(page, chartBars(detail).last());
  await expect(headline).not.toHaveText(/about/);
  expect.soft(layoutShifts(before.height, (await boxOf(headline)).height)).toEqual([]);
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
  await detail.getByRole('heading', {level: 2}).hover();
  await expect(headline).toHaveText(/about/);
}

async function loadAllPayments(
  page: Page,
  lists: RecurringSeriesLists,
  width: number,
  large: (check: () => Promise<void>) => Promise<void>,
) {
  const long = lists.expenses.series.find(
    (one) => one.transactionCount > 10 && !one.hidden && one.status === 'ACTIVE',
  );
  if (!long) return;
  if (width < 1024) await page.keyboard.press('Escape');
  const detail = page.getByRole('region', {name: 'Recurring payment details'});
  await seriesRow(page, long).getByRole('button').click();
  await expect(detail).toContainText(long.name);
  const loadMore = detail.getByRole('button', {name: 'Load more'});
  await wheelIntoView(page, loadMore);
  await large(() => expectNoHorizontalOverflow(page));
  await loadMore.click();
  await expect(loadMore).toBeHidden();
  await expectLoaded(detail);
  await expectNoHorizontalOverflow(page);
  expect.soft(await offRows(page)).toEqual([]);
  await large(() => expectNoHorizontalOverflow(page));
}

type Layout = {width: number; theme: 'light' | 'dark'; browserName: string};

async function openRecurring(
  page: Page,
  {width, theme}: Layout,
  open: () => Promise<RecurringSeriesLists>,
) {
  await page.setViewportSize({width, height: 1000});
  await page.clock.setFixedTime(NOW);
  await storeTheme(page, theme);
  const data = await open();
  await expectTheme(page, theme);
  await expect(figureOf(page)).toBeVisible();
  await expectLoaded(page);
  await page.evaluate(() => document.fonts.ready);
  return data;
}

function pageErrors(page: Page) {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  return errors;
}

async function expectListFits(
  page: Page,
  layout: Layout,
  open: () => Promise<RecurringSeriesLists>,
) {
  const errors = pageErrors(page);
  await openRecurring(page, layout, open);

  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
  expect.soft(await offRows(page)).toEqual([]);

  expect.soft(await brokenBar(page)).toEqual([]);
  await openFoldsOf(page);
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
  expect.soft(await offRows(page)).toEqual([]);
  await atLargeText(page, async () => {
    await expectNoHorizontalOverflow(page);
    expect.soft(await brokenBar(page)).toEqual([]);
    await readBar(page);
  });

  await atLargeText(page, async () => {
    const summary = figureOf(page);
    await animationsSettled(summary);
    const before = await boxOf(summary);
    await page.getByRole('radio', {name: 'All', exact: true}).click();
    await expect(summary).toContainText('Monthly bills cost about');
    await animationsSettled(summary);
    expect.soft(layoutShifts(before, await boxOf(summary))).toEqual([]);
  });
  await openAllFold(page);
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
  expect.soft(await offRows(page)).toEqual([]);
  await atLargeText(page, async () => {
    await expectNoHorizontalOverflow(page);
    expect.soft(await brokenBar(page)).toEqual([]);
    await readBar(page);
  });

  expect(errors).toEqual([]);
}

async function expectDetailsFit(
  page: Page,
  layout: Layout,
  scrolls: boolean,
  open: () => Promise<RecurringSeriesLists>,
) {
  const {width, browserName} = layout;
  const errors = pageErrors(page);
  await page.addInitScript(() => sessionStorage.setItem('wisp-recurring-view', 'all'));
  const data = await openRecurring(page, layout, open);
  const all = [...data.expenses.series, ...data.income.series];
  await expect(page.getByRole('radio', {name: 'All', exact: true})).toBeChecked();
  await openAllFold(page);
  const withDetailsAtLargeText = detailsAtLargeText(page, width, browserName);

  const lastRow = seriesRows(page).last();
  const lastKey = await lastRow.getAttribute('data-series-key');
  const opened = all.find(({key}) => key === lastKey)!;
  await page.setViewportSize({width, height: 500});
  const scroller = pageScroller(page);
  await scroller.evaluate((element) => element.scrollTo(0, element.scrollHeight));
  expect(await scroller.evaluate((element) => element.scrollTop)).toBeGreaterThanOrEqual(
    Number(scrolls),
  );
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
  await leaveLastRow(page, lastRow, width, scrolls);

  const counted = all.find(({thisMonth}) => thisMonth !== null)!;
  await seriesRow(page, counted).getByRole('button').click();
  await expect(detail).toContainText(counted.name);
  await expectLoaded(detail);
  await expect(detail.locator('dl > div').first()).toBeVisible();
  await animationsSettled(detail);
  expect.soft(await offRows(page)).toEqual([]);
  expect.soft(await cutProperties(page)).toEqual([]);
  await readChartOf(page, detail, counted);
  await withDetailsAtLargeText(() => expectNoHorizontalOverflow(page));
  await loadAllPayments(page, data, width, withDetailsAtLargeText);

  expect(errors).toEqual([]);
}

const realData = [
  {name: 'everyday', data: everydayRecurring, scrolls: true},
  {name: 'empty-month', data: yearlyBillOnly, scrolls: false},
] as const;

for (const {name, data, scrolls} of realData) {
  for (const layout of layouts) {
    const open = (page: Page) => async () => {
      const lists = seriesLists(page);
      await page.goto('/recurring');
      return lists;
    };

    test(`Recurring's list fits ${name} data at ${layout.width}px in ${layout.theme}`, async ({
      page,
      browserName,
      bankData,
    }) => {
      await bankData(data());
      await expectListFits(page, {...layout, browserName}, open(page));
    });

    test(`a recurring payment's details fit ${name} data at ${layout.width}px in ${layout.theme}`, async ({
      page,
      browserName,
      bankData,
    }) => {
      await bankData(data());
      await expectDetailsFit(page, {...layout, browserName}, scrolls, open(page));
    });
  }
}

test.describe('with worst-case data', () => {
  test.use(MOCKED);

  for (const layout of layouts) {
    const open = (page: Page) => async () => {
      const lists = worstCaseRecurring();
      await mockRecurringPage(page, lists);
      await page.goto('/recurring');
      return lists;
    };

    test(`Recurring's list fits worst-case data at ${layout.width}px in ${layout.theme}`, async ({
      page,
      browserName,
    }) => {
      test.slow();
      await expectListFits(page, {...layout, browserName}, open(page));
    });

    test(`a recurring payment's details fit worst-case data at ${layout.width}px in ${layout.theme}`, async ({
      page,
      browserName,
    }) => {
      test.slow();
      await expectDetailsFit(page, {...layout, browserName}, true, open(page));
    });
  }
});

test.describe('on a touch screen with worst-case data', () => {
  test.use({...MOCKED, hasTouch: true});

  test('a picked category whose name and amount fill a phone title line drops its icon, shows it again once the line widens or the note shortens, and drops it when the line narrows or its text grows', async ({
    page,
  }) => {
    await page.setViewportSize({width: 320, height: 900});
    await page.clock.setFixedTime(NOW);
    await mockRecurringPage(page, worstCaseRecurring());
    await page.goto('/recurring');
    await page.getByRole('radio', {name: 'All', exact: true}).click();
    const chart = barChart(page);
    const reading = readout(chart);
    const parts = chart.getByTestId('recurring-bar-segment');
    const widths = await parts.evaluateAll((all) =>
      all.map((one) => (one as HTMLElement).offsetWidth),
    );
    await atLargeText(page, async () => {
      await parts.nth(widths.indexOf(Math.max(...widths))).tap();
      await expect(reading).toContainText('€107,576.64 a month');
      await expect(reading.locator('svg')).toHaveCount(0);
      await page.setViewportSize({width: 844, height: 390});
      await expect(reading).toContainText('€107,576.64 a month');
      await expect(reading.locator('svg')).toHaveCount(1);
      await page.setViewportSize({width: 320, height: 900});
      await expect(reading).toContainText('€107,576.64 a month');
      await expect(reading.locator('svg')).toHaveCount(0);
      await page.setViewportSize({width: 440, height: 900});
      await expect(reading.locator('svg')).toHaveCount(0);
      const cheaper = worstCaseRecurring();
      cheaper.expenses.series = cheaper.expenses.series.map((one) =>
        one.category === 'ENTERTAINMENT' ? {...one, monthlyEquivalent: '1.00'} : one,
      );
      await worstCaseReply(page, '**/recurring-series?**', (route) =>
        fulfillJson<ScopedRecurringSeriesLists>(route, cheaper),
      );
      await page.context().setOffline(true);
      await page.context().setOffline(false);
      await expect(reading).not.toContainText('€107,576.64');
      await expect(reading.locator('svg')).toHaveCount(1);
      await reading.evaluate((line) => {
        line.style.fontSize = '2.5em';
        line.style.lineHeight = '1.5';
      });
      await expect(reading).toContainText('Entertainment');
      await expect(reading.locator('svg')).toHaveCount(0);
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
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.clock.setFixedTime(NOW);
    await bankData(everydayRecurring());
    const release = await holdRequests(page, '**/recurring-series?**');

    const parts = () =>
      page.locator('main').evaluate((main) => {
        const top = main.querySelector('h1')!.getBoundingClientRect().bottom;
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
              loading ? '[data-placeholder="summary"]' : 'section[aria-labelledby]',
            ),
          ),
          heading: box(
            loading
              ? scope.querySelector('[data-placeholder="heading"]')
              : scope.querySelector('section[aria-label] > div'),
          ),
          row: box(
            scope.querySelector(
              loading ? '[data-placeholder="row"] > *' : 'li[data-series-key] > *',
            ),
          ),
        };
      });
    let before;
    try {
      await page.goto('/recurring');
      await page.addStyleTag({content: `html { font-size: ${text * 100}%; }`});
      const loading = page.getByRole('status', {name: 'Loading recurring payments'});
      await expect(loading).toBeVisible();
      await expect(loading).toHaveAttribute('aria-busy', 'true');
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
      release();
    }
    await expect(figureOf(page)).toBeVisible();
    await expectLoaded(page);
    expect(layoutShifts(before, await parts())).toEqual([]);
  });
}

for (const width of [1440, 390]) {
  test(`while a recurring payment's payments load at ${width}px, its chart and rows land where their placeholders were`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.clock.setFixedTime(NOW);
    await bankData(variableBill());
    const lists = seriesLists(page);
    await page.goto('/recurring');
    const [variable] = (await lists).expenses.series;
    expect(variable.amountKind).toBe('VARIABLE');
    const release = await holdRequests(page, '**/bank-transactions?**', {
      when: (request) => new URL(request.url()).searchParams.has('filter[recurringSeriesKey]'),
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
      release();
    }
    await expect(details.getByRole('heading', {name: /^Last \d+ payments$/})).toBeVisible();
    expect(layoutShifts(before, await parts())).toEqual([]);
  });
}
