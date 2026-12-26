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
  atUsualText,
  boxOf,
  brokenAmounts,
  expectLoaded,
  expectNoHorizontalOverflow,
  expectTheme,
  layoutShifts,
  pageScroller,
  storeTheme,
  wheelPage,
} from '../../utils/layout';
import {
  amount,
  calendar,
  cancelSwitch,
  closeButton,
  detail as detailOf,
  figureOf,
  leftThisMonth,
  paymentChart,
  properties,
  showAllRecurring,
  wheelDetailsTo,
} from '../../utils/upcoming';

// Playwright: page.route misses requests a service worker answers.
test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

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
          'main [data-series-key] > button, [data-layer] [data-transaction-id] > a',
        ),
      }))
      .filter(({row}) => row !== null && row.offsetParent !== null)
      .filter(({tile, row}) => {
        const box = tile.getBoundingClientRect();
        const fits = (height: number, size: number) =>
          row!.offsetHeight === height && box.width === size && box.height === size;
        const detail = row!.querySelector<HTMLElement>('[data-column="detail"]');
        const cut = detail?.offsetParent != null && detail.scrollWidth > detail.clientWidth + 1;
        const listed = window.innerWidth >= 1000 ? fits(51, 32) : fits(64, 39);
        return cut || !(row!.matches('[data-series-key] > button') ? listed : fits(60, 36));
      })
      .map(({row}) => row!.getAttribute('aria-label') ?? row!.textContent),
  );

const cutProperties = (page: Page) =>
  properties(page).evaluateAll((rows) =>
    rows
      .filter((row) =>
        [row, ...row.querySelectorAll<HTMLElement>('dt, dd, dd > span')].some(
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
  if (width < 1000 && !scrolls) await page.keyboard.press('Escape');
}

async function closeBesideLastRow(page: Page, lastRow: Locator, width: number) {
  const detail = detailOf(page);
  if (width >= 1000) await wheelPage(lastRow, -50);
  const closeTop = (await boxOf(lastRow)).y;
  if (width >= 1000) await closeButton(page).click();
  else await page.keyboard.press('Escape');
  await expect(detail).toBeHidden();
  await animationsSettled(lastRow);
  expect(layoutShifts(closeTop, (await boxOf(lastRow)).y)).toEqual([]);
}

async function readChartOf(page: Page, series: RecurringSeries) {
  if (series.amountKind !== 'VARIABLE') return;
  const chart = paymentChart(page);
  await expect(chart).toBeVisible();
  await expectLoaded(detailOf(page));
  const before = await boxOf(amount(page));
  await chart.press('Home');
  await expect(amount(page)).not.toHaveText(/about/);
  expect.soft(layoutShifts(before.height, (await boxOf(amount(page))).height)).toEqual([]);
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
}

async function readPaidSince(
  page: Page,
  all: RecurringSeries[],
  width: number,
  large: (check: () => Promise<void>) => Promise<void>,
) {
  const cancelled = all.find(({cancellation}) => cancellation?.paidSince.length);
  if (!cancelled) return;
  if (width < 1000) await page.keyboard.press('Escape');
  await seriesRow(page, cancelled).getByRole('button').first().click();
  await expect(detailOf(page)).toContainText(cancelled.name);
  const warning = detailOf(page).locator('[data-paid-since]');
  const fits = async () => {
    await expect(warning.getByText(/^You cancelled this on 28 Dec 2025\./)).toBeInViewport({
      ratio: 1,
    });
    await expect(warning.getByRole('button', {name: 'It goes on after all'})).toBeInViewport({
      ratio: 1,
    });
    await expectNoHorizontalOverflow(page);
    expect.soft(await brokenAmounts(page)).toEqual([]);
  };
  await fits();
  await large(fits);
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
  if (width < 1000) await page.keyboard.press('Escape');
  const detail = detailOf(page);
  await seriesRow(page, long).getByRole('button').first().click();
  await expect(detail).toContainText(long.name);
  const end = detail.getByText(/^All \d+ payments$/);
  await wheelDetailsTo(page, end, 1500);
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
  await lastRow.getByRole('button').first().click();
  const detail = detailOf(page);
  await expect(detail).toContainText(opened.name);
  await expect(lastRow).toBeInViewport();
  await expectLoaded(detail);
  await animationsSettled(detail);
  await expectNoHorizontalOverflow(page);
  expect.soft(await brokenAmounts(page)).toEqual([]);
  const [frameBox, closeBox] = await Promise.all([
    boxOf(detail.locator('..')),
    boxOf(closeButton(page)),
  ]);
  expect.soft(closeBox.x + closeBox.width).toBeLessThanOrEqual(frameBox.x + frameBox.width);
  await withDetailsAtLargeText(() => expectNoHorizontalOverflow(page));
  await leaveLastRow(page, lastRow, width, scrolls);

  const counted = all.find(({thisMonth}) => thisMonth !== null)!;
  await seriesRow(page, counted).getByRole('button').first().click();
  await expect(detail).toContainText(counted.name);
  await expectLoaded(detail);
  await expect(properties(page).first()).toBeVisible();
  await animationsSettled(detail);
  expect.soft(await offRows(page)).toEqual([]);
  expect.soft(await cutProperties(page)).toEqual([]);
  await readChartOf(page, counted);
  await withDetailsAtLargeText(() => expectNoHorizontalOverflow(page));
  await readPaidSince(page, all, width, withDetailsAtLargeText);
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
  {width: 999, isSheet: true},
  {width: 1000, isSheet: false},
])
  test(`at ${width}px a payment opens in ${isSheet ? 'a sheet' : 'the panel'} alone`, async ({
    page,
    bankData,
  }) => {
    await page.setViewportSize({width, height: 900});
    await page.clock.setFixedTime(NOW);
    await bankData(everydayRecurring());
    await page.goto('/upcoming');
    await seriesRows(page).first().getByRole('button').first().click();
    await expect(detailOf(page)).toHaveCount(1);
    await expect(page.getByRole('dialog')).toHaveCount(Number(isSheet));
    await expect(page.getByRole('complementary', {name: 'Recurring payment'})).toHaveCount(
      Number(!isSheet),
    );
  });

test.describe('on a touch screen with worst-case data', () => {
  test.use({...MOCKED, hasTouch: true});

  test('at 320px every day with a payment can be tapped and stays where it is', async ({page}) => {
    await page.setViewportSize({width: 320, height: 900});
    await page.clock.setFixedTime(NOW);
    await mockRecurringPage(page, worstCaseRecurring());
    await page.goto('/upcoming');
    await expect(figureOf(page)).toBeVisible();
    for (const at of [atUsualText, atLargeText])
      await at(page, async () => {
        const due = calendar(page).locator('button:enabled');
        for (const day of [due.last(), due.first()]) {
          const before = await boxOf(day);
          expect(before.height).toBeGreaterThanOrEqual(44);
          expect(before.width).toBeGreaterThanOrEqual(38);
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
    let before;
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
    } finally {
      release();
    }
    await expect(leftThisMonth(page)).toContainText('October');
    await expectLoaded(page);
    expect(layoutShifts(before, await parts())).toEqual([]);
  });
}

for (const {width, text} of [1440, 1000, 390, 320].flatMap((width) => [
  {width, text: atUsualText},
  {width, text: atLargeText},
])) {
  test(`while a recurring payment's payments load at ${width}px${text === atLargeText ? ' with large text' : ''}, its chart and rows land where their placeholders were`, async ({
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
    const details = detailOf(page);
    const rows = details
      .getByRole('status', {name: 'Loading payments'})
      .or(details.getByRole('list', {name: /^Payments to /}));
    const parts = async () => ({
      chart: await boxOf(details.getByRole('region', {name: /^Last \d+ payments$/})),
      facts: await boxOf(details.locator('[data-facts]')),
      switches: await boxOf(cancelSwitch(page)),
      rows: (await boxOf(rows)).y,
    });
    try {
      await page.goto(`/upcoming?series=${variable.key}`);
      await text(page, async () => {
        await expect(details.getByText('Loading payments chart')).toBeAttached();
        await expect(details.locator('[data-bar-bones]')).toBeVisible();
        await expect(details.getByRole('status', {name: 'Loading payments'})).toBeAttached();
        await expect(properties(page).first()).toBeVisible();
        await expectLoaded(details);
        await page.evaluate(() => document.fonts.ready);
        await animationsSettled(details);
        const before = await parts();
        release();
        await expect(paymentChart(page)).toBeVisible();
        await expect(details.getByRole('list', {name: /^Payments to /})).toBeVisible();
        await expectLoaded(details);
        expect(layoutShifts(before, await parts())).toEqual([]);
      });
    } finally {
      release();
    }
  });
}
