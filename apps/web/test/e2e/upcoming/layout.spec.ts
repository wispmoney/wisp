import type {Locator, Page} from '@playwright/test';
import type {RecurringSeries, RecurringSeriesLists} from '@wisp/contracts';

import {everydayRecurring, variableBill, yearlyBillOnly} from '../../data/recurring-bank-data.data';
import {
  SLOW_BANK,
  mockRecurringPage,
  recurringLists,
  recurringSeries,
  worstCaseRecurring,
} from '../../data/recurring.data';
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
  expectOnLineOf,
  expectTheme,
  fingerOn,
  layoutShifts,
  storeTheme,
} from '../../utils/layout';
import {
  allRecurring,
  amount,
  backToAll,
  calendar,
  cancelSwitch,
  closeButton,
  detail as detailOf,
  figureOf,
  paymentChart,
  properties,
  showAllRecurring,
  viewTab,
  wheelDetailsTo,
} from '../../utils/upcoming';

// Playwright: page.route misses requests a service worker answers.
test.use({timezoneId: 'Europe/Amsterdam', serviceWorkers: 'block'});

const NOW = new Date('2026-10-15T10:00:00Z');
const UNREAD = {thisMonth: null, nextMonth: null};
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
          'main [data-series-key] > button, [data-layer] [data-series-key] > button, [data-layer] [data-transaction-id] > a',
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
        return cut || !listed;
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

const cutListedDays = (page: Page) =>
  allRecurring(page)
    .locator('[data-series-key]')
    .evaluateAll((rows) =>
      rows.flatMap((row) => {
        const box = row.getBoundingClientRect();
        const day = /\b\d{1,2} [A-Z][a-z]{2}\b/;
        const said = [...row.querySelectorAll<HTMLElement>('span')].filter(
          (one) =>
            one.childElementCount === 0 && !one.closest('.sr-only') && day.test(one.textContent),
        );
        const isWhole = said.some((one) => {
          const words = document.createRange();
          words.selectNodeContents(one);
          const text = words.getBoundingClientRect();
          const room = one.parentElement!.getBoundingClientRect();
          return (
            one.scrollWidth <= one.clientWidth + 1 &&
            text.right <= room.right + 1 &&
            text.bottom <= box.bottom + 1
          );
        });
        return isWhole ? [] : [row.textContent];
      }),
    );

const seriesRow = (page: Page, series: RecurringSeries) =>
  allRecurring(page).locator(`[data-series-key="${series.key}"]`).first();

async function openFolds(page: Page, name: RegExp) {
  const closed = page.getByRole('button', {name, expanded: false});
  for (let left = await closed.count(); left > 0; left--) {
    await closed.first().click();
    await expect(closed).toHaveCount(left - 1);
  }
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

async function openFromAll(page: Page, series: RecurringSeries) {
  if (await detailOf(page).isVisible()) await backToAll(page);
  await openFolds(page, /^\d+ ended$/);
  await seriesRow(page, series).getByRole('button').click();
  await expect(detailOf(page)).toContainText(series.name);
  await animationsSettled(detailOf(page));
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
  large: (check: () => Promise<void>) => Promise<void>,
) {
  const cancelled = all.find(({cancellation}) => cancellation?.paidSince.length);
  if (!cancelled) return;
  await openFromAll(page, cancelled);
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
  large: (check: () => Promise<void>) => Promise<void>,
) {
  const long = lists.expenses.series.find(
    (one) => one.transactionCount > 10 && !one.hidden && one.status === 'ACTIVE',
  );
  if (!long) return;
  const detail = detailOf(page);
  await openFromAll(page, long);
  const payments = detail.getByRole('list', {name: /^Payments (to|from) /}).getByRole('listitem');
  await wheelDetailsTo(page, payments.last(), 1500);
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
  for (const name of ['All', 'Changes', 'Hidden'] as const) {
    await viewTab(page, name).click();
    await expect(viewTab(page, name)).toHaveAttribute('aria-selected', 'true');
    await expectLoaded(allRecurring(page));
    await openFolds(page, /^\d+ ended$/);
    if (name !== 'Changes') expect.soft(await offRows(page)).toEqual([]);
    const expectWholeDays = async () => {
      await expectNoHorizontalOverflow(page);
      expect.soft(await brokenAmounts(page)).toEqual([]);
      await expect.poll(() => cutListedDays(page)).toEqual([]);
    };
    await expectWholeDays();
    await atLargeText(page, expectWholeDays);
  }

  expect(errors).toEqual([]);
}

async function expectUpdatingInPlace(
  page: Page,
  {
    known,
    updating,
    settled,
    stays,
  }: {known: RecurringSeries[]; updating: RecurringSeries[]; settled: Locator; stays: Locator[]},
) {
  const openWith = async (bills: RecurringSeries[]) => {
    await mockRecurringPage(page, recurringLists(bills));
    await page.goto('/upcoming');
    await expect(settled).toBeAttached();
  };
  const places = async () => {
    const edges: number[] = [];
    for (const place of [calendar(page), ...stays]) {
      const {y, height} = await boxOf(place);
      edges.push(y, y + height);
    }
    return edges;
  };
  const before: Awaited<ReturnType<typeof places>>[] = [];
  const remember = async () => void before.push(await places());
  const expectUpdating = async () => {
    await expect(figureOf(page).getByRole('status')).toHaveText('Updating this figure');
    await expectNoHorizontalOverflow(page);
    const still = before.shift()!.map((edge): unknown => expect.closeTo(edge, 0));
    expect.soft(await places()).toEqual(still);
  };
  await openWith(known);
  await openWith(known);
  await remember();
  await atLargeText(page, remember);
  await openWith(updating);
  await expectUpdating();
  await atLargeText(page, expectUpdating);
}

async function expectDetailsFit(
  page: Page,
  layout: Layout,
  open: () => Promise<RecurringSeriesLists>,
) {
  const {width, browserName} = layout;
  const errors = pageErrors(page);
  const data = await openRecurring(page, layout, open);
  const all = [...data.expenses.series, ...data.income.series];
  await showAllRecurring(page);
  await openFolds(page, /^\d+ ended$/);
  const withDetailsAtLargeText = detailsAtLargeText(page, width, browserName);

  const lastRow = allRecurring(page).locator('[data-series-key]').last();
  const lastKey = await lastRow.getAttribute('data-series-key');
  const opened = all.find(({key}) => key === lastKey)!;
  await page.setViewportSize({width, height: 500});
  await openFromAll(page, opened);
  const detail = detailOf(page);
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
  await backToAll(page);
  await page.setViewportSize({width, height: 1000});

  const counted = all.find(({thisMonth}) => thisMonth !== null)!;
  await openFromAll(page, counted);
  await expectLoaded(detail);
  await expect(properties(page).first()).toBeVisible();
  await animationsSettled(detail);
  expect.soft(await offRows(page)).toEqual([]);
  expect.soft(await cutProperties(page)).toEqual([]);
  await readChartOf(page, counted);
  await withDetailsAtLargeText(() => expectNoHorizontalOverflow(page));
  await readPaidSince(page, all, withDetailsAtLargeText);
  await loadAllPayments(page, data, withDetailsAtLargeText);

  expect(errors).toEqual([]);
}

const realData = [
  {name: 'everyday', data: everydayRecurring},
  {name: 'empty-month', data: yearlyBillOnly},
] as const;

for (const {name, data} of realData) {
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
      await expectDetailsFit(page, {...layout, browserName}, open(page));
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

      const {
        expenses: {
          series: [first, ...others],
        },
      } = worstCaseRecurring();
      const headings = page.locator('[data-group-heading]');
      await expectUpdatingInPlace(page, {
        known: [{...first, hidden: true}, ...others],
        updating: [{...first, ...UNREAD}, ...others],
        settled: page.getByText(`No data yet from ${SLOW_BANK}`).first(),
        stays: [headings.last()],
      });
      const bill = recurringSeries({
        key: 'a'.repeat(32),
        name: 'Example Phone',
        thisMonth: {paid: [], due: [{date: '2026-10-20', amount: '30.00', late: false}]},
      });
      await expectUpdatingInPlace(page, {
        known: [bill],
        updating: [{...bill, ...UNREAD}],
        settled: page.getByRole('button', {name: 'All recurring', disabled: false}),
        stays: [headings],
      });
    });

    test(`a recurring payment's details fit worst-case data at ${layout.width}px in ${layout.theme}`, async ({
      page,
      browserName,
    }) => {
      test.slow();
      await expectDetailsFit(page, {...layout, browserName}, open(page));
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
    await page.locator('main [data-series-key]').first().getByRole('button').first().click();
    await expect(detailOf(page)).toHaveCount(1);
    await expect(page.getByRole('dialog')).toHaveCount(Number(isSheet));
    await expect(page.getByRole('complementary', {name: 'Recurring payment'})).toHaveCount(
      Number(!isSheet),
    );
  });

test.describe('on a touch screen with worst-case data', () => {
  test.use({...MOCKED, hasTouch: true});

  test('a finger scrolls the sheet of All recurring to its last payment', async ({
    page,
    browserName,
  }) => {
    test.skip(browserName !== 'chromium', 'A finger is sent through Chromium CDP.');
    await page.setViewportSize({width: 390, height: 844});
    await page.clock.setFixedTime(NOW);
    await mockRecurringPage(page, worstCaseRecurring());
    await page.goto('/upcoming');
    await showAllRecurring(page);
    const all = allRecurring(page);
    await animationsSettled(all);
    const last = all.locator('[data-series-key]').last();
    const finger = await fingerOn(page);
    await expect(async () => {
      await finger.down({x: 195, y: 760});
      await finger.moveTo({y: 160}, 6);
      await finger.lift();
      await expect(last).toBeInViewport({ratio: 1, timeout: 300});
    }).toPass({intervals: [100]});
    await expect(all).toBeVisible();
  });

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
          await expect(day.and(page.locator(':active'))).toHaveCount(0);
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
    const release = await holdRequests(page, '**/recurring-series?**');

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
    await expect(page.getByLabel('Loading recurring payments')).toHaveCount(0);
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
        if (text === atUsualText)
          await expectOnLineOf(
            details.getByRole('heading', {name: /^Last \d+ payments$/}),
            details.getByRole('button', {name: 'Payment by payment'}),
          );
      });
    } finally {
      release();
    }
  });
}
