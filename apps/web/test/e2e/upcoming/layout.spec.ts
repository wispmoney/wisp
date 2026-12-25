import type {Locator, Page} from '@playwright/test';
import type {RecurringSeries, RecurringSeriesLists} from '@wisp/contracts';

import {everydayRecurring, variableBill, yearlyBillOnly} from '../../data/recurring-bank-data.data';
import {SLOW_BANK, mockRecurringPage, worstCaseRecurring} from '../../data/recurring.data';
import {expect, test} from '../../fixtures';
import {holdRequests} from '../../utils/api-mocks';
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
import {calendar, calendarDay, figureOf, showAllRecurring} from '../../utils/upcoming';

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
  {width: 1000, theme: 'light'},
  {width: 1000, theme: 'dark'},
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

const cutDays = (page: Page) =>
  calendar(page)
    .locator('button')
    .evaluateAll((days) =>
      days
        .filter((day) => {
          const box = day.getBoundingClientRect();
          return [...day.querySelectorAll('[aria-hidden] span:not([data-text])')].some((part) => {
            const {left, right, top, bottom, width} = part.getBoundingClientRect();
            return (
              width > 0 &&
              (left < box.left - 1 ||
                right > box.right + 1 ||
                top < box.top - 1 ||
                bottom > box.bottom + 1)
            );
          });
        })
        .map((day) => day.getAttribute('data-day')),
    );

const cutStatuses = (page: Page) =>
  page.locator('main [data-series-key]').evaluateAll((rows) =>
    rows.flatMap((row) => {
      const all = [...row.querySelectorAll<HTMLElement>('span')].filter(
        (one) =>
          one.childElementCount === 0 &&
          !one.closest('.sr-only') &&
          /days late$|^No data yet/.test(one.textContent),
      );
      const status = all.find((one) => one.checkVisibility());
      if (!status) return [];
      const {bottom, right} = status.getBoundingClientRect();
      const edge = status.closest('.overflow-hidden')!.getBoundingClientRect();
      const words = document.createRange();
      words.selectNodeContents(status);
      const isLate = status.textContent.endsWith('late');
      const isWhole =
        bottom <= edge.bottom + 1 &&
        (!isLate || words.getBoundingClientRect().right <= edge.right + 1);
      return isWhole && right <= innerWidth ? [] : [status.textContent];
    }),
  );

const seriesRows = (page: Page) => page.locator('main [data-series-key]');
const seriesRow = (page: Page, series: RecurringSeries) =>
  page.locator(`main [data-series-key="${series.key}"]`).first();

async function openFolds(page: Page, name: RegExp) {
  for (const fold of await page.getByRole('button', {name}).all()) await fold.click();
  await expect(page.getByRole('button', {name, expanded: false})).toHaveCount(0);
}

async function expectFits(page: Page) {
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
  expect.soft(await offRows(page)).toEqual([]);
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

  await expectFits(page);
  await openFolds(page, /^(Later|Paid in )/);
  await expectFits(page);
  expect.soft(await cutDays(page)).toEqual([]);
  expect.soft(await cutStatuses(page)).toEqual([]);
  await atLargeText(page, async () => {
    await expectNoHorizontalOverflow(page);
    expect.soft(await cutDays(page)).toEqual([]);
    expect.soft(await cutStatuses(page)).toEqual([]);
  });

  const days = calendar(page).locator('button:enabled');
  if (await days.count()) {
    await days.last().click();
    await expect(page.getByRole('button', {name: 'All dates'})).toBeVisible();
    await expectFits(page);
    await atLargeText(page, () => expectNoHorizontalOverflow(page));
  }
  await page.getByRole('tab', {name: 'Income'}).click();
  await expect(page.getByRole('region', {name: 'Income in the next 30 days'})).toBeVisible();
  await expectFits(page);

  await showAllRecurring(page);
  await openFolds(page, /^\d+ (ended|hidden)/);
  await expectFits(page);
  await atLargeText(page, () => expectNoHorizontalOverflow(page));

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
  const data = await openRecurring(page, layout, open);
  const all = [...data.expenses.series, ...data.income.series];
  await showAllRecurring(page);
  await openFolds(page, /^\d+ (ended|hidden)/);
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
      await page.goto('/upcoming');
      await expect(page.getByText(`No data yet from ${SLOW_BANK}`).first()).toBeAttached();
      return lists;
    };

    test(`Upcoming's list fits ${name} data at ${layout.width}px in ${layout.theme}`, async ({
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
      await page.goto('/upcoming');
      await expect(page.getByText(`No data yet from ${SLOW_BANK}`).first()).toBeAttached();
      return lists;
    };

    test(`Upcoming's list fits worst-case data at ${layout.width}px in ${layout.theme}`, async ({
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

for (const {width, isSheet} of [
  {width: 1000, isSheet: true},
  {width: 1023, isSheet: true},
  {width: 1024, isSheet: false},
])
  test(`at ${width}px a payment opens in ${isSheet ? 'a sheet' : 'the panel'} alone`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.clock.setFixedTime(NOW);
    await bankData(everydayRecurring());
    await page.goto('/upcoming');
    await seriesRows(page).first().getByRole('button').click();
    await expect(page.getByRole('region', {name: 'Recurring payment details'})).toHaveCount(1);
    await expect(page.getByRole('dialog')).toHaveCount(Number(isSheet));
    await expect(page.locator('[data-details-rail]')).toHaveCount(Number(!isSheet));
  });

test.describe('on a touch screen with worst-case data', () => {
  test.use({...MOCKED, hasTouch: true});

  test('the date strip opens at today or at the day in the address, scrolls sideways to every day, and a tapped day stays where it is', async ({
    page,
  }) => {
    await page.setViewportSize({width: 320, height: 900});
    await page.clock.setFixedTime(NOW);
    await mockRecurringPage(page, worstCaseRecurring());
    await page.goto('/upcoming');
    await expect(figureOf(page)).toBeVisible();
    const strip = calendar(page);
    await expect(calendarDay(page, '2026-10-15')).toBeInViewport();
    const lastDue = await strip.locator('button:enabled').last().getAttribute('data-day');
    await page.goto(`/upcoming?day=${lastDue}`);
    await expect(calendarDay(page, lastDue!)).toHaveAttribute('aria-pressed', 'true');
    await expect(calendarDay(page, lastDue!)).toBeInViewport({ratio: 1});
    await page.goto('/upcoming');
    await atLargeText(page, async () => {
      const first = strip.locator('button:enabled').first();
      const last = strip.locator('button:enabled').last();
      for (const day of [last, first]) {
        await strip.evaluate(
          (element, end) => (element.scrollLeft = end ? element.scrollWidth : 0),
          day === last,
        );
        await expect(day).toBeInViewport({ratio: 0.9});
        const before = await boxOf(day);
        expect(Math.min(before.width, before.height)).toBeGreaterThanOrEqual(44);
        await day.tap();
        await expect(day).toHaveAttribute('aria-pressed', 'true');
        await animationsSettled(day);
        expect(await boxOf(day)).toEqual(before);
        await expectNoHorizontalOverflow(page);
      }
    });
  });
});

for (const {width, text} of [
  {width: 1440, text: 1},
  {width: 390, text: 1},
  {width: 320, text: 1.5},
]) {
  test(`while Upcoming loads at ${width}px${text > 1 ? ' with large text' : ''}, its title, tabs, figures, calendar and list stand where they stay`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.clock.setFixedTime(NOW);
    await bankData(everydayRecurring());
    const release = await holdRequests(page, '**/recurring-series/expected?**');

    const parts = async () => {
      const calendarBox = await boxOf(calendar(page));
      const heading = page
        .getByRole('status', {name: 'Loading recurring payments'})
        .locator('div > div')
        .or(page.locator('main section[aria-label]:has(> ul)'))
        .first();
      return {
        title: await boxOf(page.getByRole('heading', {level: 1})),
        all: await boxOf(page.getByRole('button', {name: 'All recurring'})),
        tabs: await boxOf(page.getByRole('tablist')),
        summary: await boxOf(figureOf(page)),
        calendar: calendarBox,
        list: (await boxOf(heading)).y,
      };
    };
    const todayX = async () => (await boxOf(calendarDay(page, '2026-10-15'))).x;
    let before;
    let todayBefore = 0;
    try {
      await page.goto('/upcoming');
      await page.addStyleTag({content: `html { font-size: ${text * 100}%; }`});
      const loading = page.getByRole('status', {name: 'Loading recurring payments'});
      await expect(loading).toBeVisible();
      await expect(loading).toHaveAttribute('aria-busy', 'true');
      await expect(page.getByRole('button', {name: 'All recurring'})).toBeDisabled();
      await page.evaluate(() => document.fonts.ready);
      await expectNoHorizontalOverflow(page);
      before = await parts();
      todayBefore = await todayX();
    } finally {
      release();
    }
    await expect(figureOf(page)).toContainText('left to pay in October');
    await expectLoaded(page);
    expect(layoutShifts(before, await parts())).toEqual([]);
    // Chromium: a scrolled strip stops at whole pixels, so a day lands within a pixel of its place.
    expect(Math.abs((await todayX()) - todayBefore)).toBeLessThan(1);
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
    await page.goto('/upcoming');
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
      await page.goto(`/upcoming?series=${variable.key}`);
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
